package expo.modules.naikannetwork

import java.util.concurrent.Executor
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

class SyntheticTransferTest {
  @Test fun fixedProducerCrossesMailboxThroughEofAndReleasesItsSlot() {
    val mailbox = BridgeExchanges(worker = Executor { it.run() })
    try {
      repeat(3) {
        val id = mailbox.open(::syntheticTransfer)
        fun take(read: Boolean): Any? {
          mailbox.start(id, read)
          val delivery = checkNotNull(mailbox.take(id))
          check(delivery.containsKey("value"))
          mailbox.finish(id)
          return delivery["value"]
        }
        assertEquals(mapOf("status" to 200, "hasBody" to true, "headers" to mapOf("content-length" to "~10485743")), take(false))
        var total = 0
        repeat(1280) { index ->
          val wire = take(true) as String
          assertEquals(if (index == 1279) 16_350 else 16_384, wire.length)
          total += wire.length / 2
          val ordinal = wire.substring(0, 2).toInt(16) + 256 * wire.substring(2, 4).toInt(16)
          assertEquals(index, ordinal)
          if (index == 0) assertEquals("0000020304050607", wire.take(16))
          if (index == 1279) assertEquals("8788898a8b8c8d8e", wire.takeLast(16))
        }
        assertEquals(10_485_743, total)
        assertNull(take(true))
      }
    } finally {
      mailbox.shutdown()
    }
  }
}
