package expo.modules.naikannetwork

import java.util.concurrent.TimeUnit
import okhttp3.Call
import okhttp3.Connection
import okhttp3.Interceptor
import okhttp3.Protocol
import okhttp3.Request
import okhttp3.Response
import org.junit.Assert.*
import org.junit.Test

/** Runs the real response admission interceptor without a socket or native renderer. */
class RedirectClassificationTest {
  @Test fun `refused body coding preserves the redirect classification without exposing metadata`() {
    val client = boundaryClient()
    val admit = client.networkInterceptors.single()
    for ((status, coding, expected) in listOf(
      Triple(302, "gzip", "REDIRECT"),
      Triple(304, "gzip", "RESPONSE"),
      Triple(200, "gzip", "RESPONSE"),
    )) {
      val request = Request.Builder().url("https://example.invalid/")
        .tag(ExchangeAttempt::class.java, ExchangeAttempt()).build()
      val unsent = client.newCall(request)
      val headersOnly = Response.Builder().request(request).protocol(Protocol.HTTP_1_1)
        .code(status).message("fixture").header("Content-Encoding", coding).build()
      val chain = object : Interceptor.Chain {
        override fun request() = request
        override fun proceed(request: Request) = headersOnly
        override fun connection(): Connection? = null
        override fun call(): Call = unsent
        override fun connectTimeoutMillis() = 0
        override fun readTimeoutMillis() = 0
        override fun writeTimeoutMillis() = 0
        override fun withConnectTimeout(timeout: Int, unit: TimeUnit) = error("unused")
        override fun withReadTimeout(timeout: Int, unit: TimeUnit) = error("unused")
        override fun withWriteTimeout(timeout: Int, unit: TimeUnit) = error("unused")
      }
      val failure = assertThrows(BoundaryFailure::class.java) { admit.intercept(chain) }
      assertEquals(expected, failure.reason)
      assertEquals(expected, bridgeFailure(failure))
      assertTrue(unsent.isCanceled())
      assertFalse(unsent.isExecuted())
    }
  }
}
