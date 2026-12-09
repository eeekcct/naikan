package expo.modules.naikannetwork

import java.io.IOException
import java.util.concurrent.ArrayBlockingQueue
import java.util.concurrent.Executor
import java.util.concurrent.ExecutorService
import java.util.concurrent.RejectedExecutionException
import java.util.concurrent.ScheduledFuture
import java.util.concurrent.ScheduledThreadPoolExecutor
import java.util.concurrent.ThreadPoolExecutor
import java.util.concurrent.TimeUnit

internal class BridgeCall(val response: () -> Map<String, Any>, val read: () -> ByteArray?, val cancel: () -> Unit)
internal class BoundaryFailure(val reason: String) : IOException(reason)
internal const val TIMEOUT_SECONDS = 15L

private const val MAX_EXCHANGES = 2
private val wireHeaders = listOf("content-length", "content-encoding", "etag", "link", "retry-after", "x-ratelimit-remaining", "x-ratelimit-reset")
private const val HEX = "0123456789abcdef"

internal fun bridgeFailure(error: Exception): String = when (val reason = (error as? BoundaryFailure)?.reason) {
  "LIMIT", "INVALID", "RESPONSE", "BUSY", "UNSUPPORTED" -> reason
  else -> "OFFLINE"
}

/** Renderer-scoped mailbox: one operation per exchange, charged through delivery or cancellation. */
internal class BridgeExchanges(
  private val worker: Executor = ThreadPoolExecutor(MAX_EXCHANGES, MAX_EXCHANGES, 0, TimeUnit.SECONDS, ArrayBlockingQueue(MAX_EXCHANGES)),
  private val timer: ScheduledThreadPoolExecutor = ScheduledThreadPoolExecutor(MAX_EXCHANGES).apply { removeOnCancelPolicy = true },
  private val timeoutSeconds: Long = TIMEOUT_SECONDS,
) {
  private enum class Phase { RESPONSE, READ, RUNNING, READY, DELIVERING, TERMINAL }
  private class Entry(val call: BridgeCall) {
    lateinit var deadline: ScheduledFuture<*>
    var phase = Phase.RESPONSE
    var next = Phase.TERMINAL
    var ready: Map<String, Any?>? = null
    var closed = false
    var cancelled = false
  }
  private data class Outcome(val wire: Map<String, Any?>, val next: Phase)

  private val active = mutableMapOf<Int, Entry>()
  private var sequence = 0
  private var destroyed = false

  fun open(factory: () -> BridgeCall): Int = synchronized(active) {
    if (destroyed || active.size >= MAX_EXCHANGES || sequence == Int.MAX_VALUE) throw BoundaryFailure("BUSY")
    val entry = Entry(factory())
    val id = ++sequence
    entry.deadline = timer.schedule({ close(id, discardDelivery = false) }, timeoutSeconds, TimeUnit.SECONDS)
    active[id] = entry
    id
  }

  fun start(id: Int, read: Boolean) {
    val entry = synchronized(active) {
      val current = live(id)
      when (current.phase) {
        Phase.RUNNING, Phase.READY, Phase.DELIVERING -> throw BoundaryFailure("BUSY")
        else -> if (current.phase != (if (read) Phase.READ else Phase.RESPONSE)) throw BoundaryFailure("INVALID")
      }
      current.phase = Phase.RUNNING
      current
    }
    // Admission happens on the calling JS thread, before a task or its result can be queued.
    try {
      worker.execute { run(id, entry, read) }
    } catch (_: RejectedExecutionException) {
      synchronized(active) { entry.phase = Phase.TERMINAL; retire(id, entry) }
      close(id, discardDelivery = false)
      throw BoundaryFailure("OFFLINE")
    }
  }

  private fun run(id: Int, entry: Entry, read: Boolean) {
    val allowed = synchronized(active) { !destroyed && !entry.closed }
    val outcome = if (!allowed) null else try {
      if (read) {
        val bytes = entry.call.read()
        Outcome(mapOf("value" to bytes?.let(::wireChunk)), if (bytes == null) Phase.TERMINAL else Phase.READ)
      } else {
        val response = entry.call.response()
        val status = response["status"] as? Int ?: throw BoundaryFailure("RESPONSE")
        val hasBody = response["hasBody"] as? Boolean ?: throw BoundaryFailure("RESPONSE")
        val headers = response["headers"] as? Map<*, *> ?: throw BoundaryFailure("RESPONSE")
        // Expo interprets strings beginning with a reserved marker even inside a returned map.
        val safe = wireHeaders.mapNotNull { name ->
          (headers[name] as? String)?.takeIf { it.length <= 16_384 }?.let { name to "~$it" }
        }.toMap()
        Outcome(mapOf("value" to mapOf("status" to status, "hasBody" to hasBody, "headers" to safe)), if (hasBody) Phase.READ else Phase.TERMINAL)
      }
    } catch (error: Exception) {
      Outcome(mapOf("code" to "ERR_NAIKAN_${bridgeFailure(error)}"), Phase.TERMINAL)
    }
    synchronized(active) {
      if (destroyed || entry.closed || outcome == null) {
        entry.phase = Phase.TERMINAL
        retire(id, entry)
      } else {
        entry.next = outcome.next
        entry.ready = outcome.wire
        entry.phase = Phase.READY
      }
    }
  }

  fun take(id: Int): Map<String, Any?>? = synchronized(active) {
    val entry = live(id)
    when (entry.phase) {
      Phase.RUNNING -> null
      Phase.READY -> entry.ready.also { entry.ready = null; entry.phase = Phase.DELIVERING }
      Phase.DELIVERING -> throw BoundaryFailure("BUSY")
      else -> throw BoundaryFailure("INVALID")
    }
  }

  // Called only after synchronous Expo conversion returned to JS. Until then the pending slot stays charged.
  fun finish(id: Int) {
    val terminal = synchronized(active) {
      val entry = active[id] ?: throw BoundaryFailure("OFFLINE")
      if (entry.phase != Phase.DELIVERING) throw BoundaryFailure(if (entry.closed) "OFFLINE" else "INVALID")
      entry.phase = entry.next
      if (destroyed || entry.closed) {
        retire(id, entry)
        throw BoundaryFailure("OFFLINE")
      }
      entry.phase == Phase.TERMINAL
    }
    if (terminal) close(id, discardDelivery = false)
  }

  // Explicit JS abort can abandon delivery: it runs on the same renderer thread as synchronous take.
  fun abort(id: Int) = close(id, discardDelivery = true)

  fun shutdown() {
    val ids = synchronized(active) { destroyed = true; active.keys.toList() }
    ids.forEach(::abort)
    timer.shutdownNow()
    // Let admitted tasks retire their slots; tasks not started at destruction skip I/O.
    (worker as? ExecutorService)?.shutdown()
  }

  private fun live(id: Int): Entry = active[id]?.takeUnless { destroyed || it.closed } ?: throw BoundaryFailure("OFFLINE")

  private fun close(id: Int, discardDelivery: Boolean) {
    val entry = synchronized(active) {
      val current = active[id] ?: return
      current.ready = null
      if (discardDelivery && current.phase == Phase.DELIVERING) current.phase = Phase.TERMINAL
      if (current.closed) { retire(id, current); return }
      current.closed = true
      current
    }
    entry.deadline.cancel(false)
    // Never run transport cancellation under the mailbox lock. If it fails, leave the slot closed
    // and charged rather than allow new work over an exchange whose cancellation is unconfirmed.
    try { entry.call.cancel() } catch (_: Exception) { return }
    synchronized(active) { entry.cancelled = true; retire(id, entry) }
  }

  private fun retire(id: Int, entry: Entry) {
    if (entry.cancelled && entry.phase != Phase.RUNNING && entry.phase != Phase.DELIVERING) active.remove(id)
  }
}

private fun wireChunk(bytes: ByteArray): String {
  if (bytes.size !in 1..8192) throw BoundaryFailure("RESPONSE")
  return buildString(bytes.size * 2) {
    for (byte in bytes) {
      val value = byte.toInt() and 255
      append(HEX[value shr 4])
      append(HEX[value and 15])
    }
  }
}
