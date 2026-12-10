package expo.modules.naikannetwork

import java.io.File

/** Host-only scalar check; Android FileObserver and on-device startup are not exercised here. */
fun main() {
  val data = File("synthetic")
  val cache = File(data, "cache")
  val code = File(data, "code_cache")
  check(storageArea(cache, StorageArea.INTERNAL_OTHER, cache, code) == StorageArea.INTERNAL_CACHE)
  check(storageArea(code, StorageArea.INTERNAL_OTHER, cache, code) == StorageArea.INTERNAL_CODE)
  check(storageArea(File(code, "child"), StorageArea.INTERNAL_CODE, cache, code) == StorageArea.INTERNAL_CODE)
  check(storageArea(File(data, "unknown"), StorageArea.INTERNAL_OTHER, cache, code) == StorageArea.INTERNAL_OTHER)
  check(storageArea(File("external/cache"), StorageArea.EXTERNAL_CACHE, cache, code) == StorageArea.EXTERNAL_CACHE)
  check(storageArea(File("external/files"), StorageArea.EXTERNAL_FILES, cache, code) == StorageArea.EXTERNAL_FILES)

  val baseline = StorageTally().apply { add(StorageArea.INTERNAL_OTHER, 65) }
  val observed = StorageTally().apply {
    add(StorageArea.INTERNAL_OTHER, 65)
    add(StorageArea.INTERNAL_CODE, 844288)
  }
  val high = baseline.max(observed).max(baseline)
  check(baseline.files == 1L && baseline.bytes == 65L && observed.files == 2L && observed.bytes == 844353L)
  val report = baseline.describe(high, baseline, IntArray(StorageArea.entries.size).apply { this[StorageArea.INTERNAL_CODE.ordinal] = 1 })
  check(report.size == StorageArea.entries.size * 5)
  check(report["internalCodeEvents"] == 1)
  check(report["internalCodePeakBytesDelta"] == 844288L)
  check(report["internalCodeFinalBytesDelta"] == 0L)
  check(report["internalCodePeakFilesDelta"] == 1L)
  check(report["internalCodeFinalFilesDelta"] == 0L)
  check(report["internalOtherPeakBytesDelta"] == 0L)
  check(observed.describe(high, baseline, IntArray(StorageArea.entries.size))["internalCodeFinalBytesDelta"] == -844288L)
  println("PASS storage attribution host scalars")
}
