package expo.modules.naikannetwork

import expo.modules.kotlin.exception.CodedException
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

class NaikanHermesFixtureModule : Module() {
  // Keep the shipping polling cadence; allow this synthetic measurement to outlast the release deadline.
  private val exchanges = BridgeExchanges(timeoutSeconds = 60)

  override fun definition() = ModuleDefinition {
    Name("NaikanHermesFixture")
    Function("open") { fixtureCall { exchanges.open(::syntheticTransfer) } }
    Function("start") { id: Int, read: Boolean -> fixtureCall { exchanges.start(id, read) } }
    // Same synchronous, nullable generic JNI conversion as the shipping adapter.
    Function("take") { id: Int -> fixtureCall<Any?> { exchanges.take(id) } }
    Function("finish") { id: Int -> fixtureCall { exchanges.finish(id) } }
    Function("abort") { id: Int -> exchanges.abort(id) }
    OnDestroy { exchanges.shutdown() }
  }

  private fun <T> fixtureCall(action: () -> T): T = try { action() } catch (error: Exception) {
    throw CodedException("ERR_NAIKAN_${bridgeFailure(error)}", "Synthetic mailbox operation failed", null)
  }
}
