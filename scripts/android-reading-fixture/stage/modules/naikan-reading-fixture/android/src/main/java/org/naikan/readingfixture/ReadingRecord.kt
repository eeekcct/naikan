package org.naikan.readingfixture

import java.io.File
import java.io.FileNotFoundException
import java.io.FileOutputStream

/** Fixed synthetic record; no credentials, content or user-supplied path. */
internal class ReadingRecord(directory: File) {
  private val record = File(directory, "synthetic-reading-v1.json")
  private val pending = File(directory, "synthetic-reading-v1.pending")

  @Synchronized
  fun read(): String? = try {
    record.inputStream().use {
      val bytes = ByteArray(MAX_BYTES + 1)
      var count = 0
      while (count < bytes.size) {
        val read = it.read(bytes, count, bytes.size - count)
        if (read < 0) break
        count += read
      }
      check(count <= MAX_BYTES)
      bytes.decodeToString(endIndex = count, throwOnInvalidSequence = true)
    }
  } catch (error: FileNotFoundException) {
    if (record.exists()) throw error
    null
  }

  @Synchronized
  fun write(value: String): Boolean {
    val bytes = value.encodeToByteArray()
    check(bytes.size in 1..MAX_BYTES)
    try {
      FileOutputStream(pending).use {
        it.write(bytes)
        it.fd.sync()
      }
      // Same app-private directory. No acknowledgement before publishing the synced file.
      check(pending.renameTo(record))
      return true
    } finally {
      if (pending.exists()) pending.delete()
    }
  }

  companion object {
    private const val MAX_BYTES = 8192
  }
}