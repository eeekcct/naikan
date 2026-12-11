package expo.modules.naikanstorage

import android.content.Context
import android.os.SystemClock
import com.facebook.react.bridge.ReactContext
import com.facebook.react.common.LifecycleState
import expo.modules.kotlin.exception.CodedException
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import java.io.IOException
import java.util.concurrent.Executors
import java.util.concurrent.ScheduledFuture
import java.util.concurrent.ScheduledThreadPoolExecutor
import java.util.concurrent.TimeUnit
import org.json.JSONArray
import org.json.JSONObject

// Independent of JS. Registration is not admission to private storage.
private const val RELEASE_STORAGE_VERIFIED = false
private const val MAX_ID = 9_007_199_254_740_991L
private const val RECORD_LIMIT = 2048
private const val LIFECYCLE_EVENT = "onPrivateLifecycleChanged"
private val CACHE_SHA = Regex("(?:[0-9a-f]{40}|[0-9a-f]{64})")

class NaikanPrivateStorageModule : Module() {
  @Volatile private var owner: PrivateStorage? = null
  @Volatile private var foreground: AndroidPrivateLifecycle? = null
  @Volatile private var destroyed = false
  @Volatile private var credentialScope: CacheScope? = null
  private val foregroundLock = Any()
  private val worker = Executors.newSingleThreadExecutor()
  private val expiry = ScheduledThreadPoolExecutor(1).apply { removeOnCancelPolicy = true }
  private val cache = CacheMailbox(worker)
  private var timer: ScheduledFuture<*>? = null

  private data class CacheScope(val account: Long, val generation: Long, val repositories: Set<Long>, val wallUntil: Long)

  override fun definition() = ModuleDefinition {
    Name("NaikanPrivateStorage")
    Events(LIFECYCLE_EVENT)
    OnCreate { resumeForeground() }
    OnActivityEntersForeground { resumeForeground() }
    OnActivityEntersBackground { foreground?.pause() }
    OnActivityDestroys { foreground?.pause() }
    OnDestroy {
      destroyForeground()
      credentialScope = null
      cache.close()
      expiry.shutdownNow()
      worker.shutdown()
    }

    Function("lifecycleStamp") { if (RELEASE_STORAGE_VERIFIED) stamp().toDouble() else 0.0 }
    Function("elapsedRealtime") { gated { SystemClock.elapsedRealtime().toDouble() } }
    AsyncFunction("isUnlocked") {
      gated {
        stamp() > 0
      }
    }
    AsyncFunction("readPendingPurge") { gated<Any?> { wireScope(openOwner().readPendingPurge()) } }
    AsyncFunction("readPurgeRecovery") { gated<Any?> { wireScope(openOwner().readPurgeRecovery()) } }
    AsyncFunction("readSession") {
      gated<Any?> {
        invalidateCacheScope()
        openOwner().readCredential(PrivateStorage.Record.SESSION)?.let { bytes ->
          require(bytes.size <= RECORD_LIMIT && bytes.all { it.toInt() in 32..126 })
          val record = bytes.toString(Charsets.US_ASCII)
          credentialScope = cacheScope(JSONObject(record))
          "~$record"
        }
      }
    }
    AsyncFunction("writeSession") { account: Double, wire: String ->
      gated {
        val accountId = id(account)
        require(wire.length in 2..(RECORD_LIMIT + 1) && wire.startsWith('~'))
        val record = wire.substring(1)
        require(record.all { it.code in 32..126 })
        val json = JSONObject(record)
        val scoped = cacheScope(json)
        require(jsonId(json.get("accountId")) == accountId)
        invalidateCacheScope()
        openOwner().writeCredential(PrivateStorage.Record.SESSION, accountId, record.toByteArray(Charsets.US_ASCII))
        credentialScope = scoped
        true
      }
    }
    Function("closeForLogout") { account: Double ->
      gated {
        val closed = currentOwner().closeForLogout(id(account)) // Never open or initialize here.
        invalidateCacheScope()
        closed
      }
    }
    AsyncFunction("beginPurge") { account: Double, repository: Double ->
      gated {
        val accountId = id(account)
        val repo = if (repository == 0.0) null else id(repository)
        // New cache tickets require a newly acknowledged session record after deletion.
        invalidateCacheScope()
        openOwner().beginPurge(accountId, repo)
        true
      }
    }
    AsyncFunction("finishPurge") { gated { openOwner().finishPurge(); true } }
    AsyncFunction("verifyPurge") { gated { openOwner().verifyPurge(); true } }
    AsyncFunction("clearPurge") { gated { openOwner().clearPurge(); true } }

    // ReadingPersistence is synchronous. No key-owner discovery on the JS caller thread.
    Function("readPositions") { account: Double, repository: Double ->
      gated {
        val epoch = stamp()
        require(epoch > 0)
        val rows = JSONArray()
        for (item in currentOwner().readPositions(id(account), id(repository))) {
          rows.put(JSONArray().put(item.workId()).put(item.editionId()).put(item.chapterId()).put(item.anchor()).put(item.order()))
        }
        val value = rows.toString()
        require(value.length <= 384 * 1024 && stamp() == epoch)
        "~$value"
      }
    }
    Function("savePosition") { account: Double, repository: Double, work: String, edition: String, chapter: String, anchor: String,
        generation: Double, deadline: Double ->
      gated {
        val store = currentOwner()
        val accountId = id(account)
        val repositoryId = id(repository)
        val guard = readingWritePermit(store, accountId, repositoryId, id(generation), id(deadline))
        store.savePosition(accountId, repositoryId, PrivateStorage.Position(work, edition, chapter, anchor, 0L), guard)
        true
      }
    }
    Function("readSize") { account: Double ->
      gated<Any?> {
        val epoch = stamp()
        require(epoch > 0)
        currentOwner().readReadingSize(id(account)).also { require(stamp() == epoch) }
      }
    }
    Function("saveSize") { account: Double, repository: Double, size: Double, generation: Double, deadline: Double ->
      gated {
        require(size == size.toInt().toDouble())
        val store = currentOwner()
        val accountId = id(account)
        val guard = readingWritePermit(store, accountId, id(repository), id(generation), id(deadline))
        store.saveReadingSize(accountId, size.toInt(), guard)
        true
      }
    }

    Function("reserveCache") { account: Double, repository: Double, commit: String, blob: String,
        generation: Double, deadline: Double, size: Double, wireTag: String? ->
      gated { reserve(account, repository, commit, blob, generation, deadline, size, wireTag).toDouble() }
    }
    Function("appendCache") { ticket: Double, wire: String -> gated { cache.append(id(ticket), wire) } }
    Function("startCache") { ticket: Double -> gated { cache.start(id(ticket)) } }
    Function("cacheResult") { ticket: Double -> gated<Any?> { cache.result(id(ticket)) } }
    Function("takeCache") { ticket: Double -> gated { cache.take(id(ticket)) } }
    Function("cancelCache") { ticket: Double -> gated { cache.cancel(id(ticket)) } }
  }

  private fun context(): Context = checkNotNull(appContext.reactContext).applicationContext
  private fun currentOwner(): PrivateStorage = checkNotNull(owner)

  @Synchronized private fun openOwner(): PrivateStorage {
    return owner ?: AndroidPrivateStorage.openRelease(context()).also { owner = it }
  }

  private fun resumeForeground() {
    synchronized(foregroundLock) {
      if (!RELEASE_STORAGE_VERIFIED || destroyed) return
      if (foreground == null) {
        val context = appContext.reactContext?.applicationContext ?: return
        foreground = AndroidPrivateLifecycle(context) {
          cache.discardExpired()
          try { sendEvent(LIFECYCLE_EVENT) } catch (_: Exception) { /* Renderer already gone. */ }
        }
      }
      foreground?.resume {
        val react = appContext.reactContext as? ReactContext
        appContext.currentActivity.takeIf { react?.lifecycleState == LifecycleState.RESUMED }
      }
    }
  }

  private fun destroyForeground() = synchronized(foregroundLock) {
    destroyed = true
    foreground?.destroy()
    foreground = null
  }

  private fun stamp(): Long = foreground?.stamp() ?: 0L

  private fun invalidateCacheScope() {
    credentialScope = null
    cache.discardExpired()
  }

  private fun cacheScope(json: JSONObject): CacheScope? {
    if (json.getString("phase") != "ready") return null
    val repositories = json.getJSONArray("repositoryIds")
    val pair = json.getJSONObject("pair")
    require(repositories.length() <= RECORD_LIMIT)
    return CacheScope(jsonId(json.get("accountId")), jsonId(json.get("generation")),
      (0 until repositories.length()).map { jsonId(repositories.get(it)) }.toSet(),
      minOf(jsonId(pair.get("accessExpiresAt")), jsonId(pair.get("refreshExpiresAt"))))
  }

  private fun readingWritePermit(store: PrivateStorage, account: Long, repository: Long,
      generation: Long, until: Long): PrivateStorage.Checkpoint {
    val epoch = stamp()
    val storeGeneration = store.cacheGeneration()
    val scope = checkNotNull(credentialScope)
    require(scope.account == account && scope.generation == generation && repository in scope.repositories)
    return PrivateReading.writePermit(epoch, until, ::stamp, SystemClock::elapsedRealtime) {
      credentialScope === scope && store.cacheGeneration() == storeGeneration && System.currentTimeMillis() < scope.wallUntil
    }
  }

  private fun jsonId(value: Any): Long = id((value as Number).toDouble())

  private fun reserve(account: Double, repository: Double, commit: String, blob: String,
      generation: Double, deadline: Double, size: Double, wireTag: String?): Long {
    val accountId = id(account)
    val repositoryId = id(repository)
    val tokenGeneration = id(generation)
    val until = id(deadline)
    val now = SystemClock.elapsedRealtime()
    require(until > now && until - now <= 300_000 && size == size.toInt().toDouble() &&
      size >= 0 && size <= CacheMailbox.MAX_BODY && commit.length in 40..64 && blob.length in 40..64 &&
      CACHE_SHA.matches(commit) && CACHE_SHA.matches(blob))
    val tag = wireTag?.let { require(it.length in 3..513 && it.startsWith('~')); it.substring(1) }
    val store = currentOwner()
    val storeGeneration = store.cacheGeneration()
    val epoch = stamp()
    val scope = checkNotNull(credentialScope)
    require(epoch > 0 && scope.account == accountId && scope.generation == tokenGeneration && repositoryId in scope.repositories)
    val guard = PrivateStorage.Checkpoint {
      if (stamp() != epoch || SystemClock.elapsedRealtime() >= until || credentialScope !== scope ||
          store.cacheGeneration() != storeGeneration) throw IOException()
    }
    val ticket = cache.reserve(size.toInt(), tag, guard) { active, input ->
      if (tag == null) {
        val hit = store.cacheRead(accountId, repositoryId, commit, blob, size.toInt(), active)
        if (hit == null) false else CacheMailbox.Hit(hit.etag(), hit.bytes())
      } else {
        store.cachePut(accountId, repositoryId, commit, blob, PrivateContentCache.Body(tag, checkNotNull(input)), active)
      }
    }
    if (ticket != 0L) {
      try {
        timer?.cancel(false)
        timer = expiry.schedule(Runnable { cache.cancel(ticket) }, maxOf(0L, until - SystemClock.elapsedRealtime()), TimeUnit.MILLISECONDS)
      } catch (failure: RuntimeException) { cache.cancel(ticket); throw failure }
    }
    return ticket
  }

  private fun id(value: Double): Long {
    require(value >= 1 && value <= MAX_ID.toDouble() && value == value.toLong().toDouble())
    return value.toLong()
  }

  private fun wireScope(scope: LongArray?): List<Double>? = scope?.map { it.toDouble() }

  private inline fun <T> gated(action: () -> T): T {
    if (!RELEASE_STORAGE_VERIFIED) throw CodedException("ERR_NAIKAN_STORAGE_DISABLED", "Private storage unavailable", null)
    return try { action() }
    catch (_: Exception) { throw CodedException("ERR_NAIKAN_STORAGE", "Private storage operation failed", null) }
  }
}
