package expo.modules.naikannetwork

import java.io.IOException
import java.net.InetAddress
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicBoolean
import okhttp3.Call
import okhttp3.Connection
import okhttp3.Dns
import okhttp3.EventListener
import okhttp3.Interceptor
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.ResponseBody.Companion.asResponseBody
import okhttp3.mockwebserver.MockResponse
import okhttp3.mockwebserver.MockWebServer
import okhttp3.mockwebserver.SocketPolicy
import okhttp3.tls.HandshakeCertificates
import okhttp3.tls.HeldCertificate
import okio.Buffer
import okio.ForwardingSource
import okio.buffer
import org.junit.Assert.*
import org.junit.Test

/** Shared host/ART tests. They do not load Expo, JNI, or a Hermes renderer. */
class NetworkLoopbackFixtureTest {
  private fun fixture(
    interceptor: Interceptor? = null,
    listener: EventListener = EventListener.NONE,
    block: (MockWebServer, OkHttpClient, BridgeExchanges) -> Unit,
  ) {
    val loopback = InetAddress.getByAddress(byteArrayOf(127, 0, 0, 1))
    val cert = HeldCertificate.Builder().commonName("fixture.test").addSubjectAlternativeName("fixture.test").build()
    val keys = HandshakeCertificates.Builder().heldCertificate(cert).build()
    val trust = HandshakeCertificates.Builder().addTrustedCertificate(cert.certificate).build()
    val client = boundaryClient(OkHttpClient.Builder()
      .dns(object : Dns {
        override fun lookup(hostname: String) = listOf(loopback).also { check(hostname == "fixture.test") }
      })
      .sslSocketFactory(trust.sslSocketFactory(), trust.trustManager)
      .eventListener(listener)
      .apply { if (interceptor != null) addInterceptor(interceptor) })
    val mailbox = BridgeExchanges()
    MockWebServer().use { server ->
      server.useHttps(keys.sslSocketFactory(), false)
      server.start(loopback, 0)
      try { block(server, client, mailbox) } finally { mailbox.shutdown() }
    }
  }

  private fun open(server: MockWebServer, client: OkHttpClient, mailbox: BridgeExchanges, cap: Int): Int = mailbox.open {
    val url = server.url("/synthetic").newBuilder().host("fixture.test").build()
    val request = Request.Builder().url(url).tag(ExchangeAttempt::class.java, ExchangeAttempt()).build()
    val exchange = BoundedExchange(client.newCall(request), cap)
    BridgeCall(exchange::response, exchange::read, exchange::cancel)
  }

  private fun receive(mailbox: BridgeExchanges, id: Int): Map<String, Any?> {
    val start = System.nanoTime()
    while (System.nanoTime() - start < TimeUnit.SECONDS.toNanos(TIMEOUT_SECONDS)) {
      val message = mailbox.take(id)
      if (message != null) {
        mailbox.finish(id)
        return message
      }
      Thread.sleep(1) // Poll the real mailbox without spin-waiting; not a timing assertion.
    }
    throw AssertionError("Mailbox did not deliver")
  }

  private fun response(mailbox: BridgeExchanges, id: Int) {
    mailbox.start(id, read = false)
    val reply = receive(mailbox, id).getValue("value") as Map<*, *>
    assertEquals(200, reply["status"])
    assertEquals(true, reply["hasBody"])
  }

  private fun pull(mailbox: BridgeExchanges, id: Int): Map<String, Any?> {
    mailbox.start(id, read = true)
    return receive(mailbox, id)
  }

  private fun observePull(aroundRead: (() -> Long) -> Long): Interceptor = Interceptor { chain ->
    val reply = chain.proceed(chain.request())
    val body = checkNotNull(reply.body)
    val source = object : ForwardingSource(body.source()) {
      override fun read(sink: Buffer, byteCount: Long): Long = aroundRead { super.read(sink, byteCount) }
    }
    reply.newBuilder().body(source.buffer().asResponseBody(body.contentType(), body.contentLength())).build()
  }

  @Test fun closeDelimitedCapRejectsTheNextByteWithoutDelivery() = fixture { server, client, mailbox ->
    for (overflow in listOf(false, true)) {
      server.enqueue(MockResponse().setBody(if (overflow) "abc!" else "abc")
        .removeHeader("Content-Length").setHeader("Connection", "close")
        .setSocketPolicy(SocketPolicy.DISCONNECT_AT_END))
      val id = open(server, client, mailbox, 3)
      response(mailbox, id)
      val delivered = StringBuilder()
      while (true) {
        val result = pull(mailbox, id)
        if (result["value"] == null) {
          assertEquals(if (overflow) mapOf("code" to "ERR_NAIKAN_LIMIT") else mapOf("value" to null), result)
          break
        }
        delivered.append(result["value"] as String)
        assertTrue(delivered.length <= 6)
      }
      // When the sentinel is in the same read, the whole final chunk is withheld.
      if (overflow) assertTrue("616263".startsWith(delivered.toString()))
      else assertEquals("616263", delivered.toString())
    }
    assertEquals(2, server.requestCount)
  }

  @Test fun declaredOversizeIsRejectedBeforeReadingBody() {
    val started = AtomicBoolean()
    val interceptor = observePull { read ->
      started.set(true)
      read()
    }
    fixture(interceptor) { server, client, mailbox ->
      server.enqueue(MockResponse().setBody("four"))
      val id = open(server, client, mailbox, 3)
      response(mailbox, id)
      assertEquals(mapOf("code" to "ERR_NAIKAN_LIMIT"), pull(mailbox, id))
      assertFalse("must reject Content-Length before reading", started.get())
      assertEquals(1, server.requestCount)
    }
  }

  @Test fun abortDuringBlockedBodyPullReleasesTheConnection() {
    val enteringPull = CountDownLatch(1)
    val exitingPull = CountDownLatch(1)
    val released = CountDownLatch(1)
    val interrupted = AtomicBoolean()
    val listener = object : EventListener() {
      override fun connectionReleased(call: Call, connection: Connection) { released.countDown() }
    }
    val interceptor = observePull { read ->
      enteringPull.countDown()
      try {
        read()
      } catch (error: IOException) {
        interrupted.set(true)
        throw error
      } finally {
        exitingPull.countDown()
      }
    }
    fixture(interceptor, listener) { server, client, mailbox ->
      server.enqueue(MockResponse().setBody("ab").setBodyDelay(4, TimeUnit.SECONDS))
      val id = open(server, client, mailbox, 2)
      response(mailbox, id)
      assertNotNull(server.takeRequest(1, TimeUnit.SECONDS))
      mailbox.start(id, read = true)
      assertTrue("worker entered socket pull", enteringPull.await(2, TimeUnit.SECONDS))
      assertEquals("socket pull must still be pending", 1L, exitingPull.count)
      mailbox.abort(id)
      assertEquals("OFFLINE", assertThrows(BoundaryFailure::class.java) { mailbox.take(id) }.reason)
      assertTrue("abort must unblock the reader", exitingPull.await(2, TimeUnit.SECONDS))
      assertTrue("the underlying read must fail, not complete normally", interrupted.get())
      assertTrue("abort must release the connection", released.await(2, TimeUnit.SECONDS))
    }
  }

  @Test fun nearLimitTransferDeliversAllBlocksBeforeDeadline() = fixture { server, client, mailbox ->
    val cap = 10 * 1024 * 1024
    val payload = cap - 17
    val pattern = ByteArray(8192) { (it and 0xff).toByte() }
    val body = Buffer()
    repeat(payload / pattern.size) { body.write(pattern) }
    body.write(pattern, 0, payload % pattern.size)
    server.enqueue(MockResponse().setBody(body))
    val start = System.nanoTime()
    val id = open(server, client, mailbox, cap)
    response(mailbox, id)
    var admitted = 0
    var pulls = 0
    while (true) {
      val wire = pull(mailbox, id).getValue("value") as String? ?: break
      assertTrue(wire.length in 2..16_384 && wire.length % 2 == 0)
      for (i in wire.indices step 2) {
        val value = admitted++ and 0xff
        check(wire[i] == HEX[value shr 4] && wire[i + 1] == HEX[value and 15]) { "Unexpected synthetic byte" }
      }
      pulls++
    }
    val elapsedMs = TimeUnit.NANOSECONDS.toMillis(System.nanoTime() - start)
    assertEquals(payload, admitted)
    val request = checkNotNull(server.takeRequest(1, TimeUnit.SECONDS))
    assertEquals("identity", request.getHeader("Accept-Encoding"))
    assertNull(request.getHeader("Authorization"))
    assertEquals(1, server.requestCount)
    measurement = "NAIKAN_NETWORK_LOOPBACK bytes=$admitted pulls=$pulls elapsed_ms=$elapsedMs"
    println(measurement)
  }

  companion object {
    private const val HEX = "0123456789abcdef"
    var measurement: String? = null
      private set
  }
}
