package expo.modules.naikannetwork

import expo.modules.kotlin.exception.CodedException
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import okhttp3.EventListener
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.Call
import java.net.InetAddress

class ExpoNetworkFixtureModule : Module() {
  private val client = boundaryClient(OkHttpClient.Builder()
    .dns(object : okhttp3.Dns {
      override fun lookup(hostname: String): List<InetAddress> {
        if (hostname != "127.0.0.1") throw java.net.UnknownHostException()
        return listOf(InetAddress.getByAddress(byteArrayOf(127, 0, 0, 1)))
      }
    })
    .eventListener(object : EventListener() {
      override fun connectionAcquired(call: Call, connection: okhttp3.Connection) { ObserveRead.acquired++ }
      override fun connectionReleased(call: Call, connection: okhttp3.Connection) { ObserveRead.released++ }
    }))
  private val exchanges = BridgeExchanges()
  private var caseId: String? = null
  private var measurement: ReceiveMeasurement? = null

  override fun definition() = ModuleDefinition {
    Name("NaikanExpoNetworkFixture")
    Function("startupReady") { sanitized { StartupStorageObservation.ready() } }
    Function("endStartup") { sanitized { StartupStorageObservation.end() } }
    Function("startupResult") { sanitized<Any?> { StartupStorageObservation.result() } }
    Function("stopStartup") { StartupStorageObservation.stop() }
    Function("prepare") { scenario: String -> sanitized {
      if (measurement != null ||
        scenario !in setOf("offline-control", "below", "exact", "declared", "overflow", "cancel", "recover", "text-size", "raw-ceiling")) {
        throw BoundaryFailure("INVALID")
      }
      val offlineOnly = scenario == "offline-control"
      StartupStorageObservation.admit(offlineOnly)
      ObserveRead.reset()
      val context = appContext.reactContext ?: throw BoundaryFailure("INVALID")
      measurement = ReceiveMeasurement(context)
      measurement?.prepare()
      caseId = if (offlineOnly) null else scenario
    } }
    Function("ready") { sanitized { measurement?.ready() == true } }
    Function("open") { url: String, method: String, headers: Map<String, String>, cap: Double, body: String? ->
      sanitized {
        val selected = caseId ?: throw BoundaryFailure("INVALID")
        if (measurement?.ready() != true || url != "https://api.github.com/repos/synthetic/fixture/git/blobs/" + "0".repeat(40) ||
          method != "GET" || headers.keys != setOf("Accept", "Authorization", "X-GitHub-Api-Version") || body != null ||
          cap != (when (selected) { "text-size" -> 2097152; "raw-ceiling" -> 10485760; else -> 65536 }).toDouble()) {
          throw BoundaryFailure("INVALID")
        }
        caseId = null // Single attempt. No request metadata or credentials get forwarded.
        exchanges.open {
          val request = Request.Builder().url("http://127.0.0.1:18765/$selected")
            .tag(ExchangeAttempt::class.java, ExchangeAttempt()).build()
          val exchange = BoundedExchange(client.newCall(request), cap.toInt())
          BridgeCall(exchange::response, exchange::read, exchange::cancel)
        }
      }
    }
    // Same synchronous, nullable generic Expo conversion and delivery sequence as the disabled release module.
    Function("start") { id: Int, read: Boolean -> sanitized { exchanges.start(id, read) } }
    Function("take") { id: Int -> sanitized<Any?> { exchanges.take(id) } }
    Function("finish") { id: Int -> sanitized { exchanges.finish(id) } }
    Function("abort") { id: Int -> exchanges.abort(id) }
    Function("readPending") { ObserveRead.entered > ObserveRead.exited }
    Function("settled") { ObserveRead.settled() }
    Function("mark") { sanitized { measurement?.mark() ?: throw BoundaryFailure("INVALID") } }
    Function("end") { sanitized { measurement?.end() ?: throw BoundaryFailure("INVALID") } }
    Function("result") { sanitized<Any?> {
      measurement?.result()?.let { summary ->
        measurement?.close()
        measurement = null
        caseId = null
        summary + ObserveRead.summary()
      }
    } }
    Function("stopMeasurement") {
      measurement?.close()
      measurement = null
      caseId = null
    }
    OnDestroy {
      StartupStorageObservation.stop()
      exchanges.shutdown()
      client.connectionPool.evictAll()
      measurement?.close()
    }
  }

  private fun <T> sanitized(action: () -> T): T = try { action() } catch (error: Exception) {
    throw CodedException("ERR_NAIKAN_${bridgeFailure(error)}", "Synthetic fixture failed", null)
  }
}
