package expo.modules.naikannetwork

import java.util.concurrent.CountDownLatch
import java.util.concurrent.Executor
import java.util.concurrent.RejectedExecutionException
import java.util.concurrent.ScheduledFuture
import java.util.concurrent.ScheduledThreadPoolExecutor
import java.util.concurrent.TimeUnit
import org.junit.Assert.*
import org.junit.Test

class BridgeExchangesTest {
  private val headers = mapOf("status" to 200, "headers" to mapOf("etag" to "__expo_dynamic_extension__#12"), "hasBody" to true)

  @Test fun rejectsBeforeEnqueueAndChargesUntilSynchronousDeliveryIsAcknowledged() {
    val queued = ArrayDeque<Runnable>()
    val pool = BridgeExchanges(Executor { queued.addLast(it) }, ScheduledThreadPoolExecutor(1))
    try {
      val id = pool.open { BridgeCall({ headers }, { byteArrayOf(0, 128.toByte(), -1) }, {}) }
      rejected("INVALID") { pool.start(id, read = true) }
      pool.start(id, read = false)
      repeat(200) { rejected("BUSY") { pool.start(id, read = false) } }
      assertEquals(1, queued.size)
      assertNull(pool.take(id))
      queued.removeFirst().run()
      rejected("BUSY") { pool.start(id, read = true) }
      val response = pool.take(id)?.get("value") as Map<*, *>
      assertEquals(mapOf("etag" to "~__expo_dynamic_extension__#12"), response["headers"])
      rejected("BUSY") { pool.take(id) }
      rejected("BUSY") { pool.start(id, read = true) }
      assertTrue(queued.isEmpty())
      pool.finish(id)
      pool.start(id, read = true)
      queued.removeFirst().run()
      assertEquals(mapOf("value" to "0080ff"), pool.take(id))
      pool.finish(id)
    } finally { pool.shutdown() }
  }

  @Test fun abortKeepsSlotWhileCancellationAndWorkerAreStillUnwinding() {
    // Run both orders: neither cancellation nor worker retirement by itself frees the slot.
    for (workerFirst in listOf(false, true)) {
      val entered = CountDownLatch(1)
      val releaseWorker = CountDownLatch(1)
      val cancelling = CountDownLatch(1)
      val releaseCancel = CountDownLatch(1)
      val workerDone = CountDownLatch(1)
      var worker: Thread? = null
      val pool = BridgeExchanges(Executor { task ->
        worker = Thread { try { task.run() } finally { workerDone.countDown() } }.apply { start() }
      }, ScheduledThreadPoolExecutor(1))
      val call = BridgeCall({ headers }, { null }, {})
      val id = pool.open { BridgeCall({ entered.countDown(); await(releaseWorker); headers }, { null }, {
        cancelling.countDown()
        await(releaseCancel)
      }) }
      pool.open { call }
      pool.start(id, read = false)
      val abort = Thread { pool.abort(id) }
      try {
        await(entered)
        abort.start()
        await(cancelling)
        rejected("BUSY") { pool.open { call } }
        if (workerFirst) { releaseWorker.countDown(); await(workerDone) }
        else { releaseCancel.countDown(); abort.join(3000); assertFalse(abort.isAlive) }
        rejected("BUSY") { pool.open { call } }
        rejected("OFFLINE") { pool.take(id) }
        releaseWorker.countDown()
        releaseCancel.countDown()
        await(workerDone)
        abort.join(3000)
        assertFalse(abort.isAlive)
        pool.open { call }
      } finally {
        releaseWorker.countDown()
        releaseCancel.countDown()
        abort.join(3000)
        worker?.join(3000)
        pool.shutdown()
      }
    }
  }

  @Test fun rendererShutdownDiscardsReadyDataAndPreventsQueuedWorkFromStarting() {
    val queued = ArrayDeque<Runnable>()
    val pool = BridgeExchanges(Executor { queued.addLast(it) }, ScheduledThreadPoolExecutor(1))
    var started = 0
    var cancelled = 0
    val call = BridgeCall({ started++; headers }, { null }, { cancelled++ })
    val ready = pool.open { call }
    pool.start(ready, read = false)
    queued.removeFirst().run()
    val pending = pool.open { call }
    pool.start(pending, read = false)

    pool.shutdown()
    queued.removeFirst().run()
    assertEquals(1, started)
    assertEquals(2, cancelled)
    rejected("OFFLINE") { pool.take(ready) }
    rejected("OFFLINE") { pool.take(pending) }
    rejected("BUSY") { pool.open { call } }
  }

  @Test fun defaultDeadlineSchedules15SecondsAndCannotReleaseAResultDuringDelivery() {
    val deadlines = ArrayDeque<Runnable>()
    val timer = object : ScheduledThreadPoolExecutor(1) {
      override fun schedule(command: Runnable, delay: Long, unit: TimeUnit): ScheduledFuture<*> {
        assertEquals(15_000L, unit.toMillis(delay))
        deadlines.addLast(command)
        return super.schedule({}, 1, TimeUnit.DAYS)
      }
    }
    val pool = BridgeExchanges(Executor(Runnable::run), timer)
    try {
      var cancelled = 0
      val call = BridgeCall({ headers }, { null }, { cancelled++ })
      val id = pool.open { call }
      pool.open { call }
      pool.start(id, read = false)
      assertNotNull(pool.take(id))
      deadlines.removeFirst().run()
      assertEquals(1, cancelled)
      rejected("BUSY") { pool.open { call } }
      rejected("OFFLINE") { pool.finish(id) }
      pool.open { call }
    } finally { pool.shutdown() }
  }

  @Test fun rejectedDispatchIsCancelledWithoutLeavingAnAdmissionSlotOccupied() {
    val pool = BridgeExchanges(Executor { throw RejectedExecutionException() }, ScheduledThreadPoolExecutor(1))
    try {
      var cancelled = 0
      val call = BridgeCall({ fail("rejected work ran"); headers }, { null }, { cancelled++ })
      val id = pool.open { call }
      pool.open { call }
      rejected("OFFLINE") { pool.start(id, read = false) }
      assertEquals(1, cancelled)
      pool.open { call }
    } finally { pool.shutdown() }
  }

  @Test fun workerFailuresCrossAsFixedCodesAndReleaseOnAcknowledgment() {
    val pool = BridgeExchanges(Executor(Runnable::run), ScheduledThreadPoolExecutor(1))
    try {
      var cancelled = 0
      val call = BridgeCall({ headers }, { throw BoundaryFailure("__expo_dynamic_extension__#12") }, { cancelled++ })
      val id = pool.open { call }
      pool.start(id, read = false)
      assertNotNull(pool.take(id))
      pool.finish(id)
      pool.start(id, read = true)
      assertEquals(mapOf("code" to "ERR_NAIKAN_OFFLINE"), pool.take(id))
      assertEquals(0, cancelled)
      pool.finish(id)
      assertEquals(1, cancelled)
      rejected("OFFLINE") { pool.start(id, read = true) }
    } finally { pool.shutdown() }
  }

  private fun await(latch: CountDownLatch) { assertTrue(latch.await(3, TimeUnit.SECONDS)) }

  private fun rejected(reason: String, action: () -> Unit) {
    try { action(); fail("expected $reason") }
    catch (error: BoundaryFailure) { assertEquals(reason, error.reason) }
  }
}
