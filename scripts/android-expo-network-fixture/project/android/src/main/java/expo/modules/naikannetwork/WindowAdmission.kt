package expo.modules.naikannetwork

// Identities are process-local and must never be exported through the bridge.
internal data class DirectoryIdentity(val device: Long, val inode: Long, val mount: String)
internal data class WindowCheckpoint(
  val tallies: Map<StorageArea, Pair<Long, Long>>,
  val roots: Map<String, DirectoryIdentity>,
  val directories: Map<String, DirectoryIdentity>,
)

internal const val MISSING_CHECKPOINT = 1
internal const val STORAGE_SEAM = 2
internal const val ROOT_SEAM = 4
internal const val WATCH_COVERAGE = 8
internal const val KNOWN_DIRTY = 16
internal const val OBSERVATION_FAULT = 32

internal fun dispatchDenials(previous: WindowCheckpoint?, current: WindowCheckpoint?, proven: Set<String>,
  dirty: Boolean, fault: Boolean): Int {
  var reasons = 0
  if (previous == null || current == null) reasons = reasons or MISSING_CHECKPOINT
  if (previous != null && current != null) {
    if (previous.tallies != current.tallies) reasons = reasons or STORAGE_SEAM
    if (previous.roots != current.roots) reasons = reasons or ROOT_SEAM
    if (previous.directories != current.directories) reasons = reasons or WATCH_COVERAGE
  }
  if (current == null || current.directories.isEmpty() || proven != current.directories.keys) reasons = reasons or WATCH_COVERAGE
  if (dirty) reasons = reasons or KNOWN_DIRTY
  if (fault) reasons = reasons or OBSERVATION_FAULT
  return reasons
}

internal enum class WatchNotice { CREATE, DELETE, CLOSE_WRITE, MODIFY, INVALIDATED, OTHER }
internal data class WatchSnapshot(val events: IntArray, val proven: Set<String>, val fault: Boolean)

// A watch counts as proven only if its own challenge produced CREATE then DELETE.
// A registration object or proof for a different directory is not a substitute.
internal class WatchEvidence(private val expected: Map<String, StorageArea>) {
  private var markers = emptyMap<String, String>()
  private val created = mutableSetOf<String>()
  private val deleted = mutableSetOf<String>()
  private val counts = IntArray(StorageArea.entries.size)
  private var invalidated = false
  private var sealed = false

  @Synchronized fun arm(names: Map<String, String>) {
    check(names.keys == expected.keys && names.values.toSet().size == expected.size)
    markers = names.toMap()
    created.clear()
    deleted.clear()
  }

  @Synchronized fun event(directory: String, name: String?, notice: WatchNotice) {
    if (sealed) return
    val area = expected.getValue(directory)
    if (name != null && name == markers[directory] && directory !in deleted) {
      when (notice) {
        WatchNotice.CREATE -> if (created.add(directory)) return
        WatchNotice.CLOSE_WRITE -> if (directory in created) return
        WatchNotice.DELETE -> if (directory in created) { deleted.add(directory); return }
        else -> Unit
      }
    }
    if (notice == WatchNotice.INVALIDATED) invalidated = true
    if (counts[area.ordinal] < Int.MAX_VALUE) counts[area.ordinal]++
  }

  @Synchronized fun snapshot(stop: Boolean = false): WatchSnapshot {
    if (stop) sealed = true
    return WatchSnapshot(counts.copyOf(), deleted.toSet(), invalidated)
  }
}
