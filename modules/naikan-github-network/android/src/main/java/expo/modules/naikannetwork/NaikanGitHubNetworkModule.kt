package expo.modules.naikannetwork

import expo.modules.kotlin.exception.CodedException
import expo.modules.kotlin.functions.Coroutine
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import java.util.concurrent.ScheduledFuture
import java.util.concurrent.ScheduledThreadPoolExecutor
import java.util.concurrent.TimeUnit

// The native entry point also refuses direct calls until the device gate is approved.
private const val RELEASE_NETWORK_VERIFIED = false

class NaikanGitHubNetworkModule : Module() {
  private data class Active(val exchange: BoundedExchange, val timeout: ScheduledFuture<*>)

  private val client = boundaryClient()
  private val timer = ScheduledThreadPoolExecutor(1).apply { removeOnCancelPolicy = true }
  private val active = mutableMapOf<Int, Active>()
  private var sequence = 0
  private var destroyed = false

  override fun definition() = ModuleDefinition {
    Name("NaikanGitHubNetwork")

    // Synchronous registration gives JS an abort handle before any I/O starts.
    Function("open") { url: String, method: String, headers: Map<String, String>, cap: Double, body: String? ->
      sanitized {
        if (!RELEASE_NETWORK_VERIFIED) throw BoundaryFailure("UNSUPPORTED")
        if (!cap.isFinite() || cap < 0 || cap > 10 * 1024 * 1024 || cap != cap.toInt().toDouble()) throw BoundaryFailure("INVALID")
        open(url, method, headers, cap.toInt(), body)
      }
    }

    AsyncFunction("response") Coroutine { id: Int ->
      withContext(Dispatchers.IO) {
        perform(id) { exchange -> exchange.response().also { if (it["hasBody"] == false) remove(id) } }
      }
    }

    AsyncFunction("read") Coroutine { id: Int ->
      withContext(Dispatchers.IO) {
        perform(id) { exchange -> exchange.read().also { if (it == null) remove(id) } }
      }
    }

    Function("abort") { id: Int -> remove(id) }
    OnDestroy { shutdown() }
  }

  private fun open(url: String, method: String, headers: Map<String, String>, cap: Int, body: String?): Int = synchronized(active) {
    if (destroyed || active.size >= 2 || sequence == Int.MAX_VALUE) throw BoundaryFailure("BUSY")
    val exchange = BoundedExchange(client.newCall(githubRequest(url, method, headers, cap, body)), cap)
    val id = ++sequence
    val timeout = timer.schedule({ remove(id) }, TIMEOUT_SECONDS, TimeUnit.SECONDS)
    active[id] = Active(exchange, timeout)
    id
  }

  private fun remove(id: Int) {
    val entry = synchronized(active) { active.remove(id) } ?: return
    entry.timeout.cancel(false)
    entry.exchange.cancel()
  }

  private fun shutdown() {
    val ids = synchronized(active) { destroyed = true; active.keys.toList() }
    ids.forEach(::remove)
    timer.shutdownNow()
    client.connectionPool.evictAll()
  }

  private fun <T> perform(id: Int, action: (BoundedExchange) -> T): T = sanitized {
    val exchange = synchronized(active) { active[id]?.exchange } ?: throw BoundaryFailure("OFFLINE")
    try { action(exchange) } catch (error: Exception) { remove(id); throw error }
  }

  // No native URL, exception text, nested cause or request data crosses on failure.
  private fun <T> sanitized(action: () -> T): T = try { action() } catch (error: Exception) {
    val reason = (error as? BoundaryFailure)?.reason ?: "OFFLINE"
    throw CodedException("ERR_NAIKAN_$reason", "GitHub network request failed", null)
  }
}
