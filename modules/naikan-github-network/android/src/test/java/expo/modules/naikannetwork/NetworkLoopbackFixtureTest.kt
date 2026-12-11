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

  private fun chunkedWire(wire: Buffer): MockResponse = MockResponse().setBody(wire)
    .removeHeader("Content-Length").setHeader("Transfer-Encoding", "chunked")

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

  @Test fun chunkedJsonArrivesThroughTheProductionMailbox() = fixture { server, client, mailbox ->
    val json = """{"device_code":"fixture","user_code":"TEST-ONLY","verification_uri":"https://github.com/login/device","expires_in":900,"interval":5}"""
    server.enqueue(MockResponse().setChunkedBody(json, 7))
    val endpoint = "https://github.com/login/device/code"
    val providerShape = githubRequest(endpoint, "POST", mapOf("accept" to "application/json",
      "content-type" to "application/x-www-form-urlencoded"), json.length, "client_id=fixture")
    val request = providerShape.newBuilder().url(server.url(providerShape.url.encodedPath).newBuilder().host("fixture.test").build()).build()
    val exchange = BoundedExchange(client.newCall(request), json.length)
    val id = mailbox.open { BridgeCall(exchange::response, exchange::read, exchange::cancel) }
    response(mailbox, id)
    val expected = json.map { "0123456789abcdef"[it.code shr 4].toString() + "0123456789abcdef"[it.code and 15] }.joinToString("")
    val received = StringBuilder()
    while (true) {
      val result = pull(mailbox, id)
      if (result["value"] == null) {
        assertEquals(mapOf("value" to null), result)
        break
      }
      received.append(result["value"] as String)
    }
    assertTrue("exact synthetic JSON expected", received.toString() == expected)
    val recorded = checkNotNull(server.takeRequest(1, TimeUnit.SECONDS))
    assertEquals("POST", recorded.method)
    assertEquals(providerShape.url.encodedPath, recorded.path)
    assertEquals("identity", recorded.getHeader("Accept-Encoding"))
    assertNull(recorded.getHeader("Authorization"))
    assertEquals(1, server.requestCount)
  }

  @Test fun exactChunkLineBudgetAllowsABoundedExtension() = fixture { server, client, mailbox ->
    server.enqueue(chunkedWire(Buffer().writeUtf8("1;x=").writeUtf8("a".repeat(1018)).writeUtf8("\r\na\r\n0\r\n\r\n")))
    val id = open(server, client, mailbox, 1)
    response(mailbox, id)
    assertEquals(mapOf("value" to "61"), pull(mailbox, id))
    assertEquals(mapOf("value" to null), pull(mailbox, id))
  }

  @Test fun oneBytePastChunkLineBudgetIsRefusedWithoutDelivery() {
    val released = CountDownLatch(1)
    val listener = object : EventListener() {
      override fun connectionReleased(call: Call, connection: Connection) { released.countDown() }
    }
    fixture(listener = listener) { server, client, mailbox ->
      server.enqueue(chunkedWire(Buffer().writeUtf8("1;x=").writeUtf8("a".repeat(1019)).writeUtf8("\r\na\r\n0\r\n\r\n")))
      val id = open(server, client, mailbox, 1)
      response(mailbox, id)
      assertEquals(mapOf("code" to "ERR_NAIKAN_RESPONSE"), pull(mailbox, id))
      assertTrue("refusal releases TLS connection", released.await(2, TimeUnit.SECONDS))
      assertEquals(1, server.requestCount)
    }
  }

  @Test fun cumulativeChunkMetadataBudgetPreventsCompletion() = fixture { server, client, mailbox ->
    val wire = Buffer()
    val line = "1;x=" + "a".repeat(1018) + "\r\na\r\n"
    repeat(256) { wire.writeUtf8(line) }
    wire.writeUtf8("0\r\n\r\n")
    server.enqueue(chunkedWire(wire))
    val id = open(server, client, mailbox, 256)
    response(mailbox, id)
    var delivered = 0
    while (true) {
      val next = pull(mailbox, id)
      if (next["value"] == null) {
        assertEquals(mapOf("code" to "ERR_NAIKAN_RESPONSE"), next)
        break
      }
      assertEquals("61", next["value"])
      assertTrue(++delivered < 256)
    }
    assertTrue(delivered > 0)
  }

  @Test fun aTrailerOrTruncatedChunkDoesNotPublishEndOfBody() = fixture { server, client, mailbox ->
    for (wire in listOf("1\r\na\r\n0\r\nETag: fixture\r\n\r\n", "1\r\na\r\n")) {
      server.enqueue(chunkedWire(Buffer().writeUtf8(wire)).setSocketPolicy(SocketPolicy.DISCONNECT_AT_END))
      val id = open(server, client, mailbox, 1)
      response(mailbox, id)
      assertEquals(mapOf("value" to "61"), pull(mailbox, id))
      assertEquals(mapOf("code" to "ERR_NAIKAN_RESPONSE"), pull(mailbox, id))
    }
  }

  @Test fun chunkedBodyBudgetRejectsTheSentinelByteWithoutDelivery() = fixture { server, client, mailbox ->
    server.enqueue(MockResponse().setChunkedBody("abcd", 1))
    val id = open(server, client, mailbox, 3)
    response(mailbox, id)
    for (prefix in listOf("61", "62", "63")) assertEquals(mapOf("value" to prefix), pull(mailbox, id))
    assertEquals(mapOf("code" to "ERR_NAIKAN_LIMIT"), pull(mailbox, id))
  }

  @Test fun responseHeaderBudgetStopsBeforeAChunkIsExposed() = fixture { server, client, mailbox ->
    server.enqueue(MockResponse().setChunkedBody("a", 1).apply {
      repeat(17) { addHeader("X-Fixture", "a".repeat(16_384)) }
    })
    val id = open(server, client, mailbox, 1)
    mailbox.start(id, read = false)
    assertEquals(mapOf("code" to "ERR_NAIKAN_RESPONSE"), receive(mailbox, id))
    assertEquals(1, server.requestCount)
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
      server.enqueue(MockResponse().setChunkedBody("ab", 1).setBodyDelay(4, TimeUnit.SECONDS))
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
      server.enqueue(MockResponse().setChunkedBody("ok", 2))
      val recovery = open(server, client, mailbox, 2)
      response(mailbox, recovery)
      assertEquals(mapOf("value" to "6f6b"), pull(mailbox, recovery))
      assertEquals(mapOf("value" to null), pull(mailbox, recovery))
    }
  }

  @Test fun nearLimitChunkedTransferDeliversAllBlocksBeforeDeadline() = fixture { server, client, mailbox ->
    val cap = 10 * 1024 * 1024
    val payload = cap - 17
    val blockSize = 8192
    fun octet(index: Int): Int {
      val offset = index % blockSize
      return (if (offset < 4) (index / blockSize) ushr (offset * 8) else offset) and 255
    }
    val body = Buffer()
    val pattern = ByteArray(blockSize)
    for (start in 0 until payload step blockSize) {
      val length = minOf(blockSize, payload - start)
      for (offset in 0 until length) pattern[offset] = octet(start + offset).toByte()
      body.write(pattern, 0, length)
    }
    server.enqueue(MockResponse().setChunkedBody(body, blockSize))
    val start = System.nanoTime()
    val id = open(server, client, mailbox, cap)
    response(mailbox, id)
    var admitted = 0
    var pulls = 0
    while (true) {
      val wire = pull(mailbox, id).getValue("value") as String? ?: break
      assertTrue(wire.length in 2..16_384 && wire.length % 2 == 0)
      for (i in wire.indices step 2) {
        val value = octet(admitted++)
        check(wire[i] == HEX[value shr 4] && wire[i + 1] == HEX[value and 15]) { "Unexpected synthetic byte" }
      }
      pulls++
    }
    val elapsedMs = TimeUnit.NANOSECONDS.toMillis(System.nanoTime() - start)
    assertEquals(payload, admitted)
    val request = checkNotNull(server.takeRequest(1, TimeUnit.SECONDS))
    assertEquals("identity", request.getHeader("Accept-Encoding"))
    assertEquals("close", request.getHeader("Connection"))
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
