package expo.modules.naikannetwork

import android.app.Activity
import android.app.Instrumentation
import android.os.Bundle
import org.junit.runner.JUnitCore

/** This runner targets its own test-only package; no app or credential store is started. */
class NetworkFixtureInstrumentation : Instrumentation() {
  override fun onCreate(arguments: Bundle?) {
    super.onCreate(arguments)
    start()
  }

  override fun onStart() {
    val result = JUnitCore.runClasses(NetworkLoopbackFixtureTest::class.java)
    val measurement = NetworkLoopbackFixtureTest.measurement
    val passed = result.wasSuccessful() && result.runCount == 4 && result.ignoreCount == 0 && measurement != null
    finish(if (passed) Activity.RESULT_OK else Activity.RESULT_CANCELED, Bundle().apply {
      putString("stream", buildString {
        append("\nNAIKAN_NETWORK_FIXTURE runtime=ART tests=${result.runCount} failures=${result.failureCount} ignored=${result.ignoreCount}\n")
        if (measurement != null) appendLine(measurement)
        for (failure in result.failures) appendLine(failure.trace)
        appendLine(if (passed) "NAIKAN_NETWORK_FIXTURE PASS" else "NAIKAN_NETWORK_FIXTURE FAIL")
      })
    })
  }
}
