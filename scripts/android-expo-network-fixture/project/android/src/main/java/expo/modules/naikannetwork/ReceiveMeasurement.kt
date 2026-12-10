package expo.modules.naikannetwork

import android.content.Context
import android.os.Build
import android.os.Debug
import android.os.Environment
import android.os.FileObserver
import android.os.storage.StorageManager
import android.os.storage.StorageVolume
import android.system.Os
import android.system.OsConstants
import java.io.File
import java.util.UUID
import java.util.concurrent.Executors
import java.util.concurrent.TimeUnit

// Fixture runs serially and requires the previous connection/read to settle before reset.
internal object ObserveRead {
  @Volatile var entered = 0
  @Volatile var exited = 0
  @Volatile var bytes = 0
  @Volatile var failures = 0
  @Volatile var acquired = 0
  @Volatile var released = 0
  fun reset() { entered = 0; exited = 0; bytes = 0; failures = 0; acquired = 0; released = 0 }
  fun enter(read: () -> Int): Int {
    entered++
    try { return read().also { if (it > 0) bytes += it } }
    catch (error: Exception) { failures++; throw error }
    finally { exited++ }
  }
  fun settled() = acquired == 1 && released == 1 && entered == exited
  fun summary() = mapOf("readCalls" to entered, "readFailures" to failures, "sourceBytes" to bytes,
    "connectionsAcquired" to acquired, "connectionsReleased" to released)
}

// Resolve the potentially creating Context getters once, before the observation.
internal class MeasurementRoots(context: Context) {
  private data class Volume(val primary: Boolean, val uuid: String?, val directory: String, val state: String)
  private data class Root(val raw: File, val resolved: File, val area: StorageArea, val volume: Volume? = null)
  private fun resolve(file: File) = file.toPath().toRealPath().toFile()
  private val storage = context.getSystemService(StorageManager::class.java) ?: throw BoundaryFailure("INVALID")
  private fun describe(volume: StorageVolume): Volume {
    val directory = volume.directory ?: throw BoundaryFailure("INVALID")
    if (volume.state != Environment.MEDIA_MOUNTED) throw BoundaryFailure("INVALID")
    return Volume(volume.isPrimary, volume.uuid, resolve(directory).path, volume.state)
  }
  private fun volumes(): Set<Volume> {
    val list = storage.storageVolumes.map(::describe)
    if (list.isEmpty() || list.count { it.primary } != 1 || list.map { it.primary to it.uuid }.toSet().size != list.size ||
      list.map { it.directory }.toSet().size != list.size) throw BoundaryFailure("INVALID")
    return list.toSet()
  }
  private fun volume(file: File): Volume = describe(storage.getStorageVolume(file) ?: throw BoundaryFailure("INVALID"))
  private val initialVolumes = volumes()
  private val data = context.dataDir.let { Root(it, resolve(it), StorageArea.INTERNAL_OTHER) }
  private val cache = context.cacheDir.let { Root(it, resolve(it), StorageArea.INTERNAL_CACHE) }
  private fun required(entries: Array<out File?>, area: StorageArea): List<Root> {
    val roots = entries.map { file ->
      val raw = file ?: throw BoundaryFailure("INVALID")
      val resolved = resolve(raw)
      val volume = volume(raw)
      if (!resolved.toPath().startsWith(File(volume.directory).toPath()) || resolved.path == volume.directory) throw BoundaryFailure("INVALID")
      Root(raw, resolved, area, volume)
    }
    if (roots.size != initialVolumes.size || roots.map { it.volume }.toSet() != initialVolumes) throw BoundaryFailure("INVALID")
    return roots
  }
  private val entries = listOf(data) + required(context.externalCacheDirs, StorageArea.EXTERNAL_CACHE) +
    required(context.getExternalFilesDirs(null), StorageArea.EXTERNAL_FILES)
  val roots = entries.map { it.resolved to it.area }
  val controlRoot = cache.resolved
  val codeRoot = File(data.resolved, "code_cache") // Never create it to classify it.

  init {
    if (!cache.resolved.toPath().startsWith(data.resolved.toPath()) || cache.resolved == data.resolved ||
      entries.any { a -> entries.any { b -> a !== b && a.resolved.toPath().startsWith(b.resolved.toPath()) } }) {
      throw BoundaryFailure("INVALID")
    }
  }
  fun verifyRoots(mounts: Mounts): Map<String, DirectoryIdentity> {
    if (volumes() != initialVolumes) throw BoundaryFailure("INVALID")
    val bindings = entries + cache
    val identities = bindings.associate { root ->
      if (resolve(root.raw) != root.resolved || (root.volume != null && volume(root.raw) != root.volume)) throw BoundaryFailure("INVALID")
      root.resolved.path to mounts.directory(root.resolved)
    }
    if (identities.size != bindings.size || identities.values.map { it.device to it.inode }.toSet().size != bindings.size) {
      throw BoundaryFailure("INVALID")
    }
    return identities
  }
}

internal class Mounts {
  // The entire matching mountinfo line is compared locally (mount ID, fs, flags,
  // root, etc). Unreadable or ambiguous evidence is not inferred from st_dev.
  private val lines = File("/proc/self/mountinfo").useLines { input -> input.map { line ->
    val fields = line.split(' ')
    if (fields.size < 10 || fields[0].toLongOrNull() == null || !fields[4].startsWith('/')) throw BoundaryFailure("INVALID")
    val point = Regex("\\\\([0-7]{3})").replace(fields[4]) { it.groupValues[1].toInt(8).toChar().toString() }
    point to line
  }.toList() }
  fun directory(file: File): DirectoryIdentity {
    val st = Os.lstat(file.path)
    if (!OsConstants.S_ISDIR(st.st_mode) || st.st_ino <= 0) throw BoundaryFailure("INVALID")
    return identity(file, st.st_dev, st.st_ino)
  }
  fun identity(file: File, device: Long, inode: Long): DirectoryIdentity {
    val matching = lines.filter { (point, _) -> file.path == point || file.path.startsWith(if (point == "/") point else "$point/") }
    val depth = matching.maxOfOrNull { it.first.length } ?: throw BoundaryFailure("INVALID")
    val mount = matching.singleOrNull { it.first.length == depth } ?: throw BoundaryFailure("INVALID")
    return DirectoryIdentity(device, inode, mount.second)
  }
}

internal data class MeasurementResult(val scalars: Map<String, Number>, val endpoint: WindowCheckpoint?)

internal class ReceiveMeasurement(private val layout: MeasurementRoots, private val previous: WindowCheckpoint? = null) {
  private val watchers = mutableListOf<FileObserver>()
  private val sampler = Executors.newSingleThreadScheduledExecutor()
  private data class Directory(val identity: DirectoryIdentity, val area: StorageArea)
  private data class Scan(val storage: StorageTally, val roots: Map<String, DirectoryIdentity>, val dirs: Map<String, Directory>) {
    fun checkpoint() = WindowCheckpoint(storage.absolute(), roots, dirs.mapValues { it.value.identity })
  }
  private data class Sample(val pssKiB: Int, val rssKiB: Long, val javaUsed: Long, val nativeAllocated: Long, val scan: Scan)
  private var watched = emptyMap<String, Directory>()
  private var evidence: WatchEvidence? = null
  private var baseline: Sample? = null
  private var high: Sample? = null
  private var frozen: MeasurementResult? = null
  private var samples = 0
  private var maxFiles = 0L
  private var maxBytes = 0L
  private val startedAt = System.nanoTime()
  private val memoryInfo = Debug.MemoryInfo()
  private var startAcks = 0
  private var endIssued = false
  private var fault = false
  private var storageChanged = false
  private var denials = 0

  private fun scan(): Scan {
    val (mounts, rootIds) = try {
      val mounts = Mounts()
      mounts to layout.verifyRoots(mounts)
    } catch (error: Exception) {
      denials = denials or ROOT_SEAM
      throw error
    }
    val tally = StorageTally()
    val dirs = mutableMapOf<String, Directory>()
    val seen = mutableSetOf<Pair<Long, Long>>()
    var entries = 0
    fun walk(file: File, parent: StorageArea, depth: Int) {
      if (depth > 32 || ++entries > 16_384) throw BoundaryFailure("INVALID")
      val st = Os.lstat(file.path)
      val area = storageArea(file, parent, layout.controlRoot, layout.codeRoot)
      when {
        OsConstants.S_ISDIR(st.st_mode) -> {
          if (dirs.size >= 128 || st.st_ino <= 0 || !seen.add(st.st_dev to st.st_ino)) throw BoundaryFailure("INVALID")
          dirs[file.path] = Directory(mounts.identity(file, st.st_dev, st.st_ino), area)
          (file.listFiles() ?: throw BoundaryFailure("INVALID")).forEach { walk(it, area, depth + 1) }
        }
        // Marker creation/deletion is synchronous under the measurement lock;
        // any file (including a leftover marker) seen by a scan is ordinary evidence.
        OsConstants.S_ISREG(st.st_mode) && st.st_size >= 0 -> tally.add(area, st.st_size)
        else -> throw BoundaryFailure("INVALID")
      }
    }
    layout.roots.forEach { (file, area) -> walk(file, area, 0) }
    if (rootIds.any { (path, id) -> dirs[path]?.identity != id }) throw BoundaryFailure("INVALID")
    return Scan(tally, rootIds, dirs)
  }

  private fun record(): Sample {
    val scan = scan()
    val base = baseline
    if (base != null && base.scan.storage.absolute() != scan.storage.absolute()) storageChanged = true
    if (base != null && scan.roots != base.scan.roots) denials = denials or ROOT_SEAM
    if (scan.dirs != watched) denials = denials or WATCH_COVERAGE
    Debug.getMemoryInfo(memoryInfo)
    val rss = File("/proc/self/status").useLines { rows ->
      rows.firstOrNull { it.startsWith("VmRSS:") }?.substringAfter(':')?.trim()?.substringBefore(' ')?.toLongOrNull()
    } ?: throw BoundaryFailure("INVALID")
    val runtime = Runtime.getRuntime()
    val own = Sample(memoryInfo.totalPss, rss, runtime.totalMemory() - runtime.freeMemory(), Debug.getNativeHeapAllocatedSize(), scan)
    val peak = high
    high = if (peak == null) own else Sample(maxOf(peak.pssKiB, own.pssKiB), maxOf(peak.rssKiB, own.rssKiB),
      maxOf(peak.javaUsed, own.javaUsed), maxOf(peak.nativeAllocated, own.nativeAllocated), own.scan.copy(storage = peak.scan.storage.max(scan.storage)))
    maxFiles = maxOf(maxFiles, scan.storage.files)
    maxBytes = maxOf(maxBytes, scan.storage.bytes)
    samples++
    return own
  }

  @Synchronized fun prepare() {
    capture {
      watched = scan().dirs
      if (watched.isEmpty()) throw BoundaryFailure("INVALID")
      val listener = WatchEvidence(watched.mapValues { it.value.area })
      evidence = listener
      val mask = FileObserver.CREATE or FileObserver.DELETE or FileObserver.MODIFY or FileObserver.ATTRIB or
        FileObserver.CLOSE_WRITE or FileObserver.MOVED_FROM or FileObserver.MOVED_TO or FileObserver.DELETE_SELF or FileObserver.MOVE_SELF
      for (path in watched.keys) watchers += object : FileObserver(File(path), mask) {
        override fun onEvent(event: Int, name: String?) {
          val notice = when {
            event and (FileObserver.DELETE_SELF or FileObserver.MOVE_SELF or 0x2000 or 0x4000 or 0x8000) != 0 -> WatchNotice.INVALIDATED
            event == FileObserver.CREATE -> WatchNotice.CREATE
            event == FileObserver.DELETE -> WatchNotice.DELETE
            event == FileObserver.CLOSE_WRITE -> WatchNotice.CLOSE_WRITE
            event == FileObserver.MODIFY -> WatchNotice.MODIFY
            else -> WatchNotice.OTHER
          }
          listener.event(path, name, notice)
        }
      }.also { it.startWatching() }
      baseline = record()
      challenge("start")
      sampler.scheduleWithFixedDelay({ synchronized(this) { if (frozen == null && !fault) capture { record() } } }, 25, 25, TimeUnit.MILLISECONDS)
    }
  }

  @Synchronized fun ready(): Boolean {
    val current = observed()
    if (fault || current.fault || frozen != null || endIssued) throw BoundaryFailure("INVALID")
    startAcks = current.proven.size
    return current.proven == watched.keys && watched.isNotEmpty()
  }

  // Called both at JS readiness and immediately before opening the native exchange.
  @Synchronized fun preDispatch(): Boolean {
    if (!ready()) return false
    val current = capture { record() }
    val observed = observed()
    val dirty = storageChanged || observed.events.any { it != 0 }
    denials = denials or dispatchDenials(previous, baseline?.scan?.checkpoint(), observed.proven, dirty, fault || observed.fault)
    denials = denials or dispatchDenials(previous, current?.scan?.checkpoint(), observed.proven, dirty, fault || observed.fault)
    if (denials != 0) throw BoundaryFailure("INVALID")
    return true
  }

  @Synchronized fun mark() { if (capture { record() } == null) throw BoundaryFailure("INVALID") }
  @Synchronized fun end() {
    if (!ready()) throw BoundaryFailure("INVALID")
    mark()
    endIssued = true
    if (capture { challenge("end") } == null) throw BoundaryFailure("INVALID")
  }
  @Synchronized fun result(): MeasurementResult? {
    frozen?.let { return it }
    val observed = observed()
    if (fault || observed.fault) return freeze(null)
    if (!endIssued || observed.proven != watched.keys || watched.isEmpty()) return null
    return freeze(capture { record() })
  }
  @Synchronized fun stop(): MeasurementResult = frozen ?: freeze(null)

  private fun challenge(phase: String) {
    val markers = watched.keys.associateWith { ".naikan-net-observer-$phase-${UUID.randomUUID()}" }
    evidence?.arm(markers) ?: throw BoundaryFailure("INVALID")
    val mounts = Mounts()
    for ((dir, name) in markers) {
      val directory = File(dir)
      if (mounts.directory(directory) != watched.getValue(dir).identity) {
        denials = denials or WATCH_COVERAGE
        throw BoundaryFailure("INVALID")
      }
      val file = File(directory, name)
      if (!file.createNewFile() || !file.delete()) throw BoundaryFailure("INVALID")
    }
  }
  private fun <T> capture(action: () -> T): T? = try { action() } catch (_: Exception) { fault = true; null }
  private fun observed(stop: Boolean = false) = evidence?.snapshot(stop) ?: WatchSnapshot(IntArray(StorageArea.entries.size), emptySet(), true)
  private fun freeze(after: Sample?): MeasurementResult {
    val observed = observed(stop = true)
    sampler.shutdownNow()
    watchers.forEach { capture { it.stopWatching() } }
    val base = baseline
    val peak = high
    val endAcks = if (endIssued) observed.proven.size else 0
    if (watched.isEmpty() || observed.proven != watched.keys) denials = denials or WATCH_COVERAGE
    val complete = after != null && base != null && !fault && !observed.fault &&
      denials and (MISSING_CHECKPOINT or ROOT_SEAM or WATCH_COVERAGE or OBSERVATION_FAULT) == 0 &&
      startAcks == watched.size && endAcks == watched.size && watched.isNotEmpty()
    val dirty = storageChanged || observed.events.any { it != 0 } || denials and STORAGE_SEAM != 0
    val scalars: Map<String, Number> = buildMap {
      put("api", Build.VERSION.SDK_INT)
      put("samples", samples)
      put("watchExpected", watched.size)
      put("watchStartAcks", if (endIssued) startAcks else observed.proven.size)
      put("watchEndAcks", endAcks)
      put("watchedDirs", if (endIssued) startAcks else observed.proven.size)
      put("observationComplete", if (complete) 1 else 0)
      put("knownStorageDirty", if (dirty) 1 else 0)
      put("dispatchDenials", denials or (if (complete) 0 else OBSERVATION_FAULT) or (if (dirty) KNOWN_DIRTY else 0))
      put("durationMs", TimeUnit.NANOSECONDS.toMillis(System.nanoTime() - startedAt))
      put("fileEvents", observed.events.sumOf { it.toLong() })
      for (area in StorageArea.entries) put("${area.label}Events", observed.events[area.ordinal])
      fun add(prefix: String, own: Sample) {
        put("${prefix}Files", if (prefix == "sampledMax") maxFiles else own.scan.storage.files)
        put("${prefix}FileBytes", if (prefix == "sampledMax") maxBytes else own.scan.storage.bytes)
        put("${prefix}PssKiB", own.pssKiB)
        put("${prefix}RssKiB", own.rssKiB)
        put("${prefix}JavaBytes", own.javaUsed)
        put("${prefix}NativeBytes", own.nativeAllocated)
        if (prefix != "sampledMax") for ((area, totals) in own.scan.storage.absolute()) {
          put("${area.label}${prefix.replaceFirstChar { it.uppercaseChar() }}Files", totals.first)
          put("${area.label}${prefix.replaceFirstChar { it.uppercaseChar() }}Bytes", totals.second)
        }
      }
      base?.let { add("baseline", it) }
      peak?.let { add("sampledMax", it) }
      after?.let { add("after", it) }
      if (base != null && peak != null && after != null) putAll(base.scan.storage.describe(peak.scan.storage, after.scan.storage, observed.events))
    }
    return MeasurementResult(scalars, if (complete && !dirty) after?.scan?.checkpoint() else null).also { frozen = it }
  }
}
