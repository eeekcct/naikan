package expo.modules.naikannetwork

import expo.modules.kotlin.exception.CodedException
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

// The native entry point also refuses direct calls until the device gate is approved.
private const val RELEASE_NETWORK_VERIFIED = false

class NaikanGitHubNetworkModule : Module() {
  private val client = boundaryClient()
  private val exchanges = BridgeExchanges()

  override fun definition() = ModuleDefinition {
    Name("NaikanGitHubNetwork")

    // Synchronous registration gives JS an abort handle before any I/O starts.
    Function("open") { url: String, method: String, headers: Map<String, String>, cap: Double, body: String? ->
      sanitized {
        if (!RELEASE_NETWORK_VERIFIED) throw BoundaryFailure("UNSUPPORTED")
        if (!cap.isFinite() || cap < 0 || cap > 10 * 1024 * 1024 || cap != cap.toInt().toDouble()) throw BoundaryFailure("INVALID")
        exchanges.open {
          val exchange = BoundedExchange(client.newCall(githubRequest(url, method, headers, cap.toInt(), body)), cap.toInt())
          BridgeCall(exchange::response, exchange::read, exchange::cancel)
        }
      }
    }

    Function("start") { id: Int, read: Boolean -> sanitized { exchanges.start(id, read) } }
    // Any? uses Expo's nullable generic JNI converter. There is no async callback owning a payload.
    Function("take") { id: Int -> sanitized<Any?> { exchanges.take(id) } }
    Function("finish") { id: Int -> sanitized { exchanges.finish(id) } }
    Function("abort") { id: Int -> exchanges.abort(id) }
    OnDestroy {
      exchanges.shutdown()
      client.connectionPool.evictAll()
    }
  }

  // No native URL, exception text, nested cause or request data crosses on failure.
  private fun <T> sanitized(action: () -> T): T = try { action() } catch (error: Exception) {
    throw CodedException("ERR_NAIKAN_${bridgeFailure(error)}", "GitHub network request failed", null)
  }
}
