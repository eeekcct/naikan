package expo.modules.naikannetwork

import java.io.File

internal enum class StorageArea(val label: String) {
  INTERNAL_CACHE("internalCache"), INTERNAL_CODE("internalCode"), INTERNAL_OTHER("internalOther"),
  EXTERNAL_CACHE("externalCache"), EXTERNAL_FILES("externalFiles"),
}

// Only compare with fixed roots; never derive a report label from an observed entry.
internal fun storageArea(file: File, parent: StorageArea, cache: File, code: File): StorageArea = when {
  parent != StorageArea.INTERNAL_OTHER -> parent
  file == cache -> StorageArea.INTERNAL_CACHE
  file == code -> StorageArea.INTERNAL_CODE
  else -> parent
}

internal class StorageTally {
  private val counts = LongArray(StorageArea.entries.size)
  private val lengths = LongArray(StorageArea.entries.size)
  val files get() = counts.sum()
  val bytes get() = lengths.sum()
  fun absolute() = StorageArea.entries.associateWith { counts[it.ordinal] to lengths[it.ordinal] }

  fun add(area: StorageArea, length: Long) {
    counts[area.ordinal]++
    lengths[area.ordinal] += length
  }

  fun max(other: StorageTally) = StorageTally().also { peak ->
    for (i in counts.indices) {
      peak.counts[i] = maxOf(counts[i], other.counts[i])
      peak.lengths[i] = maxOf(lengths[i], other.lengths[i])
    }
  }

  fun describe(peak: StorageTally, final: StorageTally, events: IntArray): Map<String, Number> = buildMap {
    for ((i, area) in StorageArea.entries.withIndex()) {
      put("${area.label}Events", events[i])
      put("${area.label}PeakFilesDelta", peak.counts[i] - counts[i])
      put("${area.label}FinalFilesDelta", final.counts[i] - counts[i])
      put("${area.label}PeakBytesDelta", peak.lengths[i] - lengths[i])
      put("${area.label}FinalBytesDelta", final.lengths[i] - lengths[i])
    }
  }
}
