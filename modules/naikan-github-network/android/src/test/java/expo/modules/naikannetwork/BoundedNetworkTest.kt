package expo.modules.naikannetwork

import java.io.ByteArrayOutputStream
import java.io.IOException
import java.net.InetAddress
import java.util.concurrent.CountDownLatch
import java.util.concurrent.Executors
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicInteger
import java.util.zip.GZIPOutputStream
import okhttp3.Call
import okhttp3.Connection
import okhttp3.Dns
import okhttp3.EventListener
import okhttp3.HttpUrl
import okhttp3.Interceptor
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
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

class BoundedNetworkTest {
  private fun withPeers(interceptor: Interceptor? = null, listener: EventListener = EventListener.NONE, test: (MockWebServer, MockWebServer, OkHttpClient) -> Unit) {
    val cert = HeldCertificate.Builder().commonName("source.test")
      .addSubjectAlternativeName("source.test").addSubjectAlternativeName("target.test").build()
    val serverKeys = HandshakeCertificates.Builder().heldCertificate(cert).build()
    val trust = HandshakeCertificates.Builder().addTrustedCertificate(cert.certificate).build()
    val client = boundaryClient(OkHttpClient.Builder()
      .dns(object : Dns { override fun lookup(hostname: String) = listOf(InetAddress.getByName("127.0.0.1")) })
      .sslSocketFactory(trust.sslSocketFactory(), trust.trustManager)
      .eventListener(listener)
      .apply { if (interceptor != null) addInterceptor(interceptor) })
    MockWebServer().use { source -> MockWebServer().use { target ->
      listOf(source, target).forEach {
        it.useHttps(serverKeys.sslSocketFactory(), false)
        it.start(InetAddress.getByName("127.0.0.1"), 0)
      }
      test(source, target, client)
    } }
  }

  private fun url(server: MockWebServer, host: String, path: String = "/"): HttpUrl = server.url(path).newBuilder().host(host).build()
  private fun call(client: OkHttpClient, url: HttpUrl, post: Boolean = false): okhttp3.Call {
    val builder = Request.Builder().url(url).header("Authorization", "Bearer synthetic").tag(ExchangeAttempt::class.java, ExchangeAttempt())
    if (post) builder.post("fixture".toRequestBody())
    return client.newCall(builder.build())
  }

  @Test fun `only canonical GitHub routes and scoped request metadata are accepted`() {
    val api = "https://api.github.com"
    val auth = mapOf("Authorization" to "Bearer ghu_synthetic")
    assertEquals("/user", githubRequest("$api/user", "GET", auth, 0, null).url.encodedPath)
    githubRequest("$api/user/installations/1/repositories?per_page=100&page=2", "GET", auth, 0, null)
    githubRequest("$api/repos/sample/fixture/commits/heads%2Fmain", "GET", auth, 0, null)
    for (size in listOf(40, 64)) for (type in listOf("trees", "blobs")) {
      githubRequest("$api/repos/sample/fixture/git/$type/${"a".repeat(size)}", "GET", auth, 0, null)
    }
    for (size in listOf(39, 41, 63, 65)) for (type in listOf("trees", "blobs")) {
      assertThrows(BoundaryFailure::class.java) { githubRequest("$api/repos/sample/fixture/git/$type/${"a".repeat(size)}", "GET", auth, 0, null) }
    }
    val token = "https://github.com/login/oauth/access_token"
    val form = mapOf("Content-Type" to "application/x-www-form-urlencoded")
    githubRequest(token, "POST", form, 65536, "client_id=fixture&grant_type=refresh_token&refresh_token=ghr_synthetic")
    for (bad in listOf("$api:443/user", "$api/user?", "$api/user#", "$api/repos/../user", "$api@source.test/user", "http://api.github.com/user", "$api/user/keys")) {
      assertThrows(BoundaryFailure::class.java) { githubRequest(bad, "GET", auth, 0, null) }
    }
    assertThrows(BoundaryFailure::class.java) { githubRequest("$api/user", "GET", auth + ("Cookie" to "fixture"), 0, null) }
    assertThrows(BoundaryFailure::class.java) { githubRequest("$api/user", "GET", auth, 8388609, null) }
    assertThrows(BoundaryFailure::class.java) { githubRequest(token, "POST", form, 0, "client_id=fixture&client_id=fixture") }
  }

  @Test fun `redirects never send a second request over TLS`() = withPeers { source, target, client ->
    for ((peer, host) in listOf(source to "source.test", target to "target.test")) {
      peer.enqueue(MockResponse().setBody("ok"))
      call(client, url(peer, host)).execute().use { assertEquals(200, it.code) }
      assertNotNull(peer.takeRequest(1, TimeUnit.SECONDS))
    }
    for (status in listOf(301, 302, 303, 307, 308)) for (post in listOf(false, true)) for (same in listOf(false, true)) {
      val destination = if (same) url(source, "source.test", "/followed") else url(target, "target.test", "/followed")
      source.enqueue(MockResponse().setResponseCode(status).setHeader("Location", destination).setBody("ignored"))
      val exchange = BoundedExchange(call(client, url(source, "source.test"), post), 0)
      val response = exchange.response()
      assertEquals(status, response["status"])
      assertEquals(false, response["hasBody"])
      val request = source.takeRequest(1, TimeUnit.SECONDS)
      assertEquals("/", request?.path)
      assertEquals(if (post) "POST" else "GET", request?.method)
    }
    assertEquals(21, source.requestCount)
    assertEquals(1, target.requestCount)
  }

  private class BodyEvents : EventListener() {
    val starts = AtomicInteger()
    val releases = AtomicInteger()
    override fun responseBodyStart(call: Call) { starts.incrementAndGet() }
    override fun connectionReleased(call: Call, connection: Connection) { releases.incrementAndGet() }
  }

  @Test fun `requests identity and refuses other content codings before any body read`() {
    val events = BodyEvents()
    withPeers(listener = events) { source, _, client ->
      val zipped = ByteArrayOutputStream().apply { GZIPOutputStream(this).use { it.write(byteArrayOf(42)) } }.toByteArray()
      for ((index, codings) in listOf(listOf("gzip"), listOf("br"), listOf("gzip", "identity"), listOf("identity, gzip")).withIndex()) {
        source.enqueue(MockResponse().setBody(Buffer().write(zipped)).apply { codings.forEach { addHeader("Content-Encoding", it) } })
        val exchange = BoundedExchange(call(client, url(source, "source.test")), 1)
        try {
          assertEquals("RESPONSE", assertThrows(BoundaryFailure::class.java) { exchange.response() }.reason)
        } finally {
          exchange.cancel()
        }
        assertEquals("identity", source.takeRequest(1, TimeUnit.SECONDS)?.getHeader("Accept-Encoding"))
        assertEquals(0, events.starts.get())
        assertEquals(index + 1, events.releases.get())
      }
      source.enqueue(MockResponse().setHeader("Content-Encoding", "Identity").setBody("ok"))
      val exchange = BoundedExchange(call(client, url(source, "source.test")), 2)
      assertEquals(200, exchange.response()["status"])
      assertArrayEquals("ok".toByteArray(), exchange.read())
      assertNull(exchange.read())
      assertEquals(1, events.starts.get())
    }
  }

  @Test fun `refused coding delivers terminal HTTP error metadata without reading or draining the body`() {
    val events = BodyEvents()
    withPeers(listener = events) { source, _, client ->
      val cases = listOf(
        Triple(401, emptyList(), emptyMap()),
        Triple(404, emptyList(), emptyMap()),
        Triple(429, listOf("Retry-After" to "45"), mapOf("retry-after" to "~45")),
        Triple(429, listOf("Retry-After" to "invalid"), emptyMap()),
        Triple(403, listOf("X-RateLimit-Remaining" to "0", "X-RateLimit-Reset" to "120"),
          mapOf("x-ratelimit-remaining" to "~0", "x-ratelimit-reset" to "~120")),
        Triple(403, listOf("Retry-After" to "45"), mapOf("retry-after" to "~45")),
        Triple(403, listOf("Retry-After" to "45", "retry-after" to "46", "X-RateLimit-Remaining" to "7"),
          mapOf("x-ratelimit-remaining" to "~7")),
        Triple(403, listOf("Retry-After" to "", "X-RateLimit-Remaining" to "0", "x-ratelimit-remaining" to "5", "X-RateLimit-Reset" to "120, 121"),
          emptyMap()),
      )
      val mailbox = BridgeExchanges(java.util.concurrent.Executor { it.run() })
      try {
        var expectedRequests = 0
        for (chunked in listOf(false, true)) for ((status, headers, wire) in cases) {
          source.enqueue(MockResponse().setResponseCode(status).apply {
            if (chunked) setChunkedBody("synthetic", 2) else setBody("synthetic").setHeader("Content-Encoding", "gzip")
            setHeader("Location", "/never").setHeader("Set-Cookie", "demo=fixture")
            setHeader("ETag", "fixture").setHeader("Link", "fixture")
            headers.forEach { (name, value) -> addHeader(name, value) }
          })
          val pending = call(client, url(source, "source.test"))
          val exchange = BoundedExchange(pending, 0)
          val id = mailbox.open { BridgeCall(exchange::response, exchange::read, exchange::cancel) }
          mailbox.start(id, false)
          assertEquals(mapOf("value" to mapOf("status" to status, "hasBody" to false, "headers" to wire)), mailbox.take(id))
          assertTrue(pending.isCanceled())
          assertEquals("BUSY", assertThrows(BoundaryFailure::class.java) { mailbox.start(id, true) }.reason)
          mailbox.finish(id)
          assertEquals("OFFLINE", assertThrows(BoundaryFailure::class.java) { mailbox.start(id, true) }.reason)
          assertEquals("identity", source.takeRequest(1, TimeUnit.SECONDS)?.getHeader("Accept-Encoding"))
          assertEquals(0, events.starts.get())
          assertEquals(++expectedRequests, events.releases.get())
        }
        assertEquals(expectedRequests, source.requestCount)
      } finally { mailbox.shutdown() }
    }
  }

  @Test fun `refuses ambiguous transfer framing before reads or internal follow-up`() {
    val events = BodyEvents()
    withPeers(listener = events) { source, _, client ->
      for ((index, status) in listOf(200, 302, 403, 503).withIndex()) {
        source.enqueue(MockResponse().setResponseCode(status).setChunkedBody("fixture", 2).apply {
          if (status == 200) addHeader("Content-Length", "7")
          if (status == 503) setHeader("Retry-After", "0")
          if (status == 302) setHeader("Location", url(source, "source.test", "/followed"))
        })
        val exchange = BoundedExchange(call(client, url(source, "source.test")), 32)
        try {
          when (status) {
            200, 302 -> assertEquals(if (status == 302) "REDIRECT" else "RESPONSE",
              assertThrows(BoundaryFailure::class.java) { exchange.response() }.reason)
            else -> assertEquals(mapOf("status" to status, "hasBody" to false, "headers" to emptyMap<String, String>()), exchange.response())
          }
        } finally {
          exchange.cancel()
        }
        assertEquals("/", source.takeRequest(1, TimeUnit.SECONDS)?.path)
        assertEquals(0, events.starts.get())
        assertEquals(index + 1, events.releases.get())
      }
      assertEquals(4, source.requestCount)
    }
  }

  @Test fun `only one uncompressed transfer coding can be admitted`() {
    val events = BodyEvents()
    withPeers(listener = events) { source, _, client ->
      val variants = listOf(
        listOf("Transfer-Encoding" to "chunked"),
        listOf("Content-Encoding" to "gzip"),
        listOf("Trailer" to "ETag"),
      )
      for ((index, fields) in variants.withIndex()) {
        source.enqueue(MockResponse().setChunkedBody("fixture", 2).apply {
          fields.forEach { (key, value) -> addHeader(key, value) }
        })
        val exchange = BoundedExchange(call(client, url(source, "source.test")), 32)
        assertEquals("RESPONSE", assertThrows(BoundaryFailure::class.java) { exchange.response() }.reason)
        assertEquals(0, events.starts.get())
        assertEquals(index + 1, events.releases.get())
      }
      assertEquals(variants.size, source.requestCount)
    }
  }

  @Test fun `certificate trust and hostname checks precede any HTTP request`() = withPeers { source, _, client ->
    val untrusted = boundaryClient(OkHttpClient.Builder()
      .dns(object : Dns { override fun lookup(hostname: String) = listOf(InetAddress.getByName("127.0.0.1")) }))
    assertThrows(javax.net.ssl.SSLHandshakeException::class.java) { call(untrusted, url(source, "source.test")).execute() }
    assertThrows(javax.net.ssl.SSLPeerUnverifiedException::class.java) { call(client, url(source, "unexpected.test")).execute() }
    assertEquals(0, source.requestCount)
    source.enqueue(MockResponse().setBody("ok"))
    call(client, url(source, "source.test")).execute().use { assertEquals(200, it.code) }
    assertEquals(1, source.requestCount)
  }

  @Test fun `close-delimited overflow and 403 diagnostic use different native limits`() = withPeers { source, _, client ->
    source.enqueue(MockResponse().setBody("over").removeHeader("Content-Length")
      .setHeader("Connection", "close").setSocketPolicy(SocketPolicy.DISCONNECT_AT_END))
    val overflow = BoundedExchange(call(client, url(source, "source.test")), 0)
    overflow.response()
    assertEquals("LIMIT", assertThrows(BoundaryFailure::class.java) { overflow.read() }.reason)
    source.enqueue(MockResponse().setResponseCode(403).setBody("fixture"))
    val diagnostic = BoundedExchange(call(client, url(source, "source.test")), 0)
    diagnostic.response()
    var admitted = 0
    while (true) admitted += diagnostic.read()?.size ?: break
    assertEquals(7, admitted)
  }

  @Test fun `cancels blocked header and body reads`() {
    val reading = CountDownLatch(1)
    val observePull = Interceptor { chain ->
      val reply = chain.proceed(chain.request())
      val body = checkNotNull(reply.body)
      val source = object : ForwardingSource(body.source()) {
        override fun read(sink: Buffer, byteCount: Long): Long {
          reading.countDown()
          return super.read(sink, byteCount)
        }
      }
      reply.newBuilder().body(source.buffer().asResponseBody(body.contentType(), body.contentLength())).build()
    }
    withPeers(observePull) { source, _, client ->
      val worker = Executors.newSingleThreadExecutor()
      try {
        source.enqueue(MockResponse().setHeadersDelay(3, TimeUnit.SECONDS).setBody("fixture"))
        val loading = BoundedExchange(call(client, url(source, "source.test")), 32)
        val headers = worker.submit { assertThrows(IOException::class.java) { loading.response() } }
        assertNotNull(source.takeRequest(2, TimeUnit.SECONDS))
        loading.cancel()
        headers.get(2, TimeUnit.SECONDS)
        source.enqueue(MockResponse().setBodyDelay(3, TimeUnit.SECONDS).setBody("fixture"))
        val streaming = BoundedExchange(call(client, url(source, "source.test")), 32)
        streaming.response()
        val body = worker.submit { assertThrows(IOException::class.java) { streaming.read() } }
        assertTrue(reading.await(2, TimeUnit.SECONDS))
        streaming.cancel()
        body.get(2, TimeUnit.SECONDS)
      } finally { worker.shutdownNow() }
    }
  }

  @Test fun `understated HTTP framing does not carry surplus into the next call`() = withPeers { source, _, client ->
    source.enqueue(MockResponse().setBody("oknot admitted").setHeader("Content-Length", "2"))
    source.enqueue(MockResponse().setBody("new"))
    for (expected in listOf("ok", "new")) {
      val exchange = BoundedExchange(call(client, url(source, "source.test")), expected.length)
      exchange.response()
      val body = ByteArrayOutputStream()
      while (true) body.write(exchange.read() ?: break)
      assertEquals(expected, body.toString("UTF-8"))
      assertEquals(0, source.takeRequest(1, TimeUnit.SECONDS)?.sequenceNumber)
    }
  }

  @Test fun `cookies and cache state never carry over to a new call`() = withPeers { source, _, client ->
    source.enqueue(MockResponse().setBody("one").setHeader("Set-Cookie", "demo=fixture").setHeader("Cache-Control", "public, max-age=300"))
    source.enqueue(MockResponse().setBody("two"))
    for (expected in listOf("one", "two")) {
      val exchange = BoundedExchange(call(client, url(source, "source.test")), 3)
      assertFalse((exchange.response()["headers"] as Map<*, *>).containsKey("set-cookie"))
      val body = ByteArrayOutputStream()
      while (true) body.write(exchange.read() ?: break)
      assertEquals(expected, body.toString("UTF-8"))
      val recorded = checkNotNull(source.takeRequest(1, TimeUnit.SECONDS))
      assertNull(recorded.getHeader("Cookie"))
      assertNull(recorded.getHeader("Proxy-Authorization"))
    }
  }
}
