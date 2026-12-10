package expo.modules.naikannetwork

fun main() {
  val storage = StorageArea.entries.associateWith { 0L to 0L } +
    (StorageArea.INTERNAL_CACHE to (1L to 5L)) + (StorageArea.EXTERNAL_CACHE to (1L to 5L))
  val ids = DirectoryIdentity(1, 2, "mount-a")
  val roots = mapOf("internal" to ids, "external" to ids.copy(inode = 3))
  val dirs = roots + ("nested" to ids.copy(inode = 4))
  val clean = WindowCheckpoint(storage, roots, dirs)
  val aliases = setOf("internal", "external", "nested")
  fun exercise(label: String, previous: WindowCheckpoint?, current: WindowCheckpoint?, proven: Set<String>,
    dirty: Boolean = false, fault: Boolean = false, expected: Int) {
    var dispatches = 0
    val mask = dispatchDenials(previous, current, proven, dirty, fault)
    if (mask == 0) dispatches++
    check(mask == expected) { label }
    check(dispatches == if (expected == 0) 1 else 0)
    println("$label mask=$mask dispatch=$dispatches")
  }
  exercise("clean", clean, clean, aliases, expected = 0)
  exercise("missing previous", null, clean, aliases, expected = 1)
  exercise("missing current", clean, null, aliases, expected = 1 or 8)
  exercise("external files count", clean, clean.copy(tallies = storage + (StorageArea.EXTERNAL_FILES to (1L to 0L))), aliases, expected = 2)
  exercise("regional bytes without aggregate change", clean,
    clean.copy(tallies = storage + (StorageArea.INTERNAL_CACHE to (1L to 3L)) + (StorageArea.EXTERNAL_CACHE to (1L to 7L))),
    aliases, expected = 2)
  exercise("external mount replaced", clean, clean.copy(roots = roots + ("external" to roots.getValue("external").copy(mount = "mount-b"))), aliases, expected = 4)
  exercise("same directory count different identity", clean,
    clean.copy(directories = dirs + ("nested" to dirs.getValue("nested").copy(inode = 9))), aliases, expected = 8)
  exercise("missing external registration", clean, clean, aliases - "external", expected = 8)
  exercise("known dirty with observation fault", clean, clean, aliases, dirty = true, fault = true, expected = 16 or 32)

  val watches = WatchEvidence(aliases.associateWith { if (it == "internal") StorageArea.INTERNAL_CACHE else StorageArea.EXTERNAL_CACHE })
  watches.arm(aliases.associateWith { "start-$it" })
  watches.event("internal", "start-internal", WatchNotice.CREATE)
  watches.event("internal", "start-internal", WatchNotice.CLOSE_WRITE)
  watches.event("internal", "start-internal", WatchNotice.DELETE)
  watches.event("external", "other", WatchNotice.MODIFY)
  watches.event("external", null, WatchNotice.INVALIDATED)
  watches.event("nested", "start-external", WatchNotice.CREATE) // Wrong directory.
  watches.event("nested", "start-nested", WatchNotice.DELETE) // No matching create.
  val observed = watches.snapshot()
  check(observed.proven == setOf("internal") && observed.fault)
  check(observed.events.sum() == 4 && observed.events[StorageArea.EXTERNAL_CACHE.ordinal] == 4)
  println("positive control per directory: proven=${observed.proven.size} knownEvents=${observed.events.sum()} fault=${observed.fault}")
  val healthy = WatchEvidence(aliases.associateWith { StorageArea.EXTERNAL_FILES })
  for (phase in listOf("start", "end")) {
    healthy.arm(aliases.associateWith { "$phase-$it" })
    for (directory in aliases) {
      healthy.event(directory, "$phase-$directory", WatchNotice.CREATE)
      if (phase == "start" || directory != "external") healthy.event(directory, "$phase-$directory", WatchNotice.DELETE)
    }
    val snapshot = healthy.snapshot()
    check(snapshot.events.all { it == 0 } && !snapshot.fault)
    check(snapshot.proven == if (phase == "start") aliases else aliases - "external")
    println("$phase challenge ACK=${snapshot.proven.size}/${aliases.size}")
  }
}
