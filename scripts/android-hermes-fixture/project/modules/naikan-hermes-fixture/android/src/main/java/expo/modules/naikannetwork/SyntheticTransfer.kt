package expo.modules.naikannetwork

private const val FIXTURE_BYTES = 10 * 1024 * 1024 - 17
private const val CHUNK_SIZE = 8192

/** Only the mailbox worker generates bytes; there is no whole-payload buffer or I/O. */
internal fun syntheticTransfer(): BridgeCall {
  var offset = 0
  return BridgeCall(
    response = { mapOf("status" to 200, "hasBody" to true, "headers" to mapOf("content-length" to FIXTURE_BYTES.toString())) },
    read = {
      if (offset == FIXTURE_BYTES) null else {
        val start = offset
        val ordinal = start / CHUNK_SIZE
        ByteArray(minOf(CHUNK_SIZE, FIXTURE_BYTES - start)) { i ->
          val index = start + i
          // A full chunk and the tail both start with a little-endian 16-bit ordinal.
          when (i) {
            0 -> ordinal
            1 -> ordinal ushr 8
            else -> index xor (index ushr 8) xor (index ushr 16)
          }.toByte()
        }.also { offset += it.size }
      }
    },
    // No resources or blocked I/O to cancel: BridgeExchanges itself abandons outstanding delivery.
    cancel = {},
  )
}
