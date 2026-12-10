package expo.modules.naikannetwork

import android.content.Context
import android.os.Build
import android.os.Debug
import android.os.FileObserver
import java.io.File
import java.nio.file.Files
import java.util.concurrent.Executors
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicIntegerArray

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

internal class ReceiveMeasurement(context: Context) : AutoCloseable {
  private val controlRoot = context.cacheDir.canonicalFile
  private val dataRoot = context.dataDir.canonicalFile
  private val codeRoot = File(dataRoot, "code_cache") // Do not create the code cache in order to classify it.
  private val roots = (listOf(dataRoot to StorageArea.INTERNAL_OTHER) +
    context.externalCacheDirs.filterNotNull().map { it.canonicalFile to StorageArea.EXTERNAL_CACHE } +
    context.getExternalFilesDirs(null).filterNotNull().map { it.canonicalFile to StorageArea.EXTERNAL_FILES }).distinctBy { it.first }
  private val beginFile = File(controlRoot, ".naikan-net-observer-start")
  private val endFile = File(controlRoot, ".naikan-net-observer-end")
  private val events = AtomicIntegerArray(StorageArea.entries.size)
  @Volatile private var began = false
  @Volatile private var ended = false
  @Volatile private var failed = false
  private val watchers = mutableListOf<FileObserver>()
  private val sampler = Executors.newSingleThreadScheduledExecutor()
  private data class Sample(val pssKiB: Int, val rssKiB: Long, val javaUsed: Long, val nativeAllocated: Long,
    val files: Long, val fileBytes: Long, val storage: StorageTally)
  private lateinit var baseline: Sample
  private lateinit var high: Sample
  private var samples = 0
  private var startedAt = 0L
  private val memoryInfo = Debug.MemoryInfo()

  private fun walk(root: File, parentArea: StorageArea, visit: (File, StorageArea) -> Unit) {
    if (Files.isSymbolicLink(root.toPath())) throw BoundaryFailure("INVALID")
    val area = storageArea(root, parentArea, controlRoot, codeRoot)
    visit(root, area)
    if (root.isDirectory) (root.listFiles() ?: throw BoundaryFailure("INVALID")).forEach { walk(it, area, visit) }
  }
  private fun sample(): Sample {
    Debug.getMemoryInfo(memoryInfo)
    val rss = File("/proc/self/status").useLines { rows ->
      rows.firstOrNull { it.startsWith("VmRSS:") }?.substringAfter(':')?.trim()?.substringBefore(' ')?.toLongOrNull()
    } ?: throw BoundaryFailure("INVALID")
    val runtime = Runtime.getRuntime()
    val storage = StorageTally()
    for ((root, area) in roots) walk(root, area) { file, category ->
      if (file != beginFile && file != endFile && file.isFile) storage.add(category, file.length())
    }
    return Sample(memoryInfo.totalPss, rss, runtime.totalMemory() - runtime.freeMemory(), Debug.getNativeHeapAllocatedSize(),
      storage.files, storage.bytes, storage)
  }
  @Synchronized private fun record(): Sample = sample().also { own ->
    samples++
    high = Sample(maxOf(high.pssKiB, own.pssKiB), maxOf(high.rssKiB, own.rssKiB),
      maxOf(high.javaUsed, own.javaUsed), maxOf(high.nativeAllocated, own.nativeAllocated),
      maxOf(high.files, own.files), maxOf(high.fileBytes, own.fileBytes), high.storage.max(own.storage))
  }
  @Suppress("DEPRECATION")
  fun prepare() {
    val mask = FileObserver.CREATE or FileObserver.DELETE or FileObserver.MODIFY or FileObserver.ATTRIB or
      FileObserver.CLOSE_WRITE or FileObserver.MOVED_FROM or FileObserver.MOVED_TO or FileObserver.DELETE_SELF or FileObserver.MOVE_SELF
    for ((root, area) in roots) walk(root, area) { dir, category ->
      if (dir.isDirectory) watchers += object : FileObserver(dir.path, mask) {
        override fun onEvent(event: Int, path: String?) {
          if (dir == controlRoot && path == beginFile.name) {
            if (event and FileObserver.DELETE != 0) began = true
          } else if (dir == controlRoot && path == endFile.name) {
            if (event and FileObserver.DELETE != 0) ended = true
          } else events.incrementAndGet(category.ordinal)
        }
      }.also { it.startWatching() }
    }
    if (watchers.isEmpty()) throw BoundaryFailure("INVALID")
    startedAt = System.nanoTime()
    baseline = sample()
    high = baseline
    sampler.scheduleWithFixedDelay({
      try { record() } catch (_: Exception) { failed = true }
    }, 25, 25, TimeUnit.MILLISECONDS)
    marker(beginFile)
  }
  fun ready(): Boolean {
    if (failed) throw BoundaryFailure("INVALID")
    return began
  }
  fun mark() { record() }
  fun end() {
    record() // Guaranteed post-exchange sample even on fast header refusal.
    marker(endFile)
  }
  @Synchronized fun result(): Map<String, Any>? {
    if (failed) throw BoundaryFailure("INVALID")
    if (!began || !ended) return null
    val after = record()
    val counts = IntArray(events.length()) { events.get(it) }
    return mapOf("api" to Build.VERSION.SDK_INT, "samples" to samples, "watchedDirs" to watchers.size,
      "durationMs" to TimeUnit.NANOSECONDS.toMillis(System.nanoTime() - startedAt),
      "fileEvents" to counts.sum(), "baselineFiles" to baseline.files, "sampledMaxFiles" to high.files, "afterFiles" to after.files,
      "baselineFileBytes" to baseline.fileBytes, "sampledMaxFileBytes" to high.fileBytes, "afterFileBytes" to after.fileBytes,
      "baselinePssKiB" to baseline.pssKiB, "sampledMaxPssKiB" to high.pssKiB, "afterPssKiB" to after.pssKiB,
      "baselineRssKiB" to baseline.rssKiB, "sampledMaxRssKiB" to high.rssKiB, "afterRssKiB" to after.rssKiB,
      "baselineJavaBytes" to baseline.javaUsed, "sampledMaxJavaBytes" to high.javaUsed, "afterJavaBytes" to after.javaUsed,
      "baselineNativeBytes" to baseline.nativeAllocated, "sampledMaxNativeBytes" to high.nativeAllocated, "afterNativeBytes" to after.nativeAllocated) +
      baseline.storage.describe(high.storage, after.storage, counts)
  }
  private fun marker(file: File) {
    if (!file.createNewFile() || !file.delete()) throw BoundaryFailure("INVALID")
  }
  override fun close() { sampler.shutdownNow(); watchers.forEach { it.stopWatching() } }
}
