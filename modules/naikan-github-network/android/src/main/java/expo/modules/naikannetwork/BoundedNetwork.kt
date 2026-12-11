package expo.modules.naikannetwork

import java.io.IOException
import java.net.Proxy
import java.util.Locale
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicBoolean
import java.util.concurrent.locks.ReentrantLock
import okhttp3.Authenticator
import okhttp3.Call
import okhttp3.ConnectionPool
import okhttp3.CookieJar
import okhttp3.HttpUrl.Companion.toHttpUrlOrNull
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Protocol
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import okhttp3.Response

private const val CHUNK = 8192
private const val DIAGNOSTIC = 64 * 1024
private const val FORM = "application/x-www-form-urlencoded"
private const val RAW = "application/vnd.github.raw+json"
internal const val TIMEOUT_SECONDS = 15L
private const val OBJECT_ID = "(?:[a-f0-9]{40}|[a-f0-9]{64})"
private val apiRoute = Regex("""/((user(/installations(/[1-9][0-9]{0,15}/repositories)?(\?per_page=100&page=[1-9][0-9]{0,3})?)?)|(repos/[A-Za-z0-9-]+/[A-Za-z0-9_.-]+(/(commits|branches)/[A-Za-z0-9_%~!'()*.-]+|/git/(trees/$OBJECT_ID(\?recursive=1)?|blobs/$OBJECT_ID))?))""")
private val apiHeaders = setOf("accept", "authorization", "x-github-api-version", "if-none-match")
private val oauthHeaders = setOf("accept", "content-type")
private val responseHeaders = setOf("content-length", "content-encoding", "etag", "link", "retry-after", "x-ratelimit-remaining", "x-ratelimit-reset")
private val bearer = Regex("Bearer ghu_[A-Za-z0-9_]+")
private val clientId = Regex("""[A-Za-z0-9_]{1,128}(\.[A-Za-z0-9_]{1,128})?""")
private val deviceCode = Regex("[A-Za-z0-9_]{1,512}")
private val refreshToken = Regex("ghr_[A-Za-z0-9_]+")

internal class BoundaryFailure(val reason: String) : IOException(reason)
internal class ExchangeAttempt { val sent = AtomicBoolean() }

// Private handoff through OkHttp's exception path: never retain the Response or its body.
private class RefusedErrorBody(val status: Int, val retryHeaders: Map<String, String>) : IOException("RESPONSE")
private val retryHeaders = listOf("retry-after", "x-ratelimit-remaining", "x-ratelimit-reset")
private val retryValue = Regex("0|[1-9][0-9]{0,11}") // GitHub's decimal fields; safe in JS even after multiplying by 1000.

internal fun boundaryClient(builder: OkHttpClient.Builder = OkHttpClient.Builder()): OkHttpClient {
  // Use the exact original provider and trust manager; the wrapper bounds its decrypted reads.
  val tls = builder.build()
  return builder.sslSocketFactory(BoundedHttp1SocketFactory(tls.sslSocketFactory), checkNotNull(tls.x509TrustManager))
    .followRedirects(false).followSslRedirects(false).retryOnConnectionFailure(false)
    .authenticator(Authenticator.NONE).proxyAuthenticator(Authenticator.NONE).proxy(Proxy.NO_PROXY)
    .cookieJar(CookieJar.NO_COOKIES).cache(null)
    // HTTP/2 permits the peer to enqueue data independently of a pull (OkHttp receive window).
    .protocols(listOf(Protocol.HTTP_1_1))
    // Never let surplus bytes after an understated length become a later exchange.
    .connectionPool(ConnectionPool(0, 1, TimeUnit.SECONDS))
    .callTimeout(TIMEOUT_SECONDS, TimeUnit.SECONDS)
    // Set this before OkHttp's BridgeInterceptor so it never installs a gzip decoder.
    .addInterceptor { chain ->
      chain.proceed(chain.request().newBuilder().header("Accept-Encoding", "identity").header("Connection", "close").build())
    }
    .addNetworkInterceptor { chain ->
      val request = chain.request()
      // OkHttp can propose some HTTP follow-ups even without redirects/connection retries.
      if (request.tag(ExchangeAttempt::class.java)?.sent?.compareAndSet(false, true) != true) throw IOException("offline")
      val wire = chain.connection()?.socket() as? BoundedHttp1Socket ?: throw IOException("offline")
      val reply = chain.proceed(request)
      val codings = reply.headers("Content-Encoding")
      val identity = codings.isEmpty() || (codings.size == 1 && codings.single().equals("identity", ignoreCase = true))
      val transfer = reply.headers("Transfer-Encoding")
      val coding = transfer.singleOrNull()
      val chunked = coding != null && coding.all { it in 'a'..'z' || it in 'A'..'Z' } &&
        coding.equals("chunked", ignoreCase = true) && reply.protocol == Protocol.HTTP_1_1 && reply.code == 200 &&
        reply.headers("Content-Length").isEmpty() && reply.headers("Trailer").isEmpty()
      if (!identity || (transfer.isNotEmpty() && !chunked)) {
        // Throw before returning the response. OkHttp 4.9.2 detaches the exchange on this
        // path; explicitly closing the body here would try to drain unread wire bytes.
        val call = chain.call()
        if (call.isCanceled()) throw IOException("offline")
        call.cancel()
        if (reply.code in 400..599) {
          val safe = if (reply.code == 403 || reply.code == 429) retryHeaders.mapNotNull { name ->
            reply.headers(name).singleOrNull()?.takeIf(retryValue::matches)?.let { name to it }
          }.toMap() else emptyMap()
          throw RefusedErrorBody(reply.code, safe)
        }
        // Retain the security decision, not the destination or the refused body.
        throw BoundaryFailure(if (reply.code in 300..399 && reply.code != 304) "REDIRECT" else "RESPONSE")
      }
      wire.admitBody(chunked)
      reply
    }.build()
}

internal fun githubRequest(raw: String, method: String, headers: Map<String, String>, cap: Int, form: String?): Request {
  fun invalid(): Nothing = throw BoundaryFailure("INVALID")
  if (raw.length > 4096) invalid()
  val url = raw.toHttpUrlOrNull() ?: invalid()
  if (url.toString() != raw || !url.isHttps || url.port != 443 || url.username.isNotEmpty() || url.password.isNotEmpty() || url.fragment != null) invalid()
  val path = url.encodedPath
  val api = url.host == "api.github.com" && method == "GET" && form == null && apiRoute.matches(path + (url.encodedQuery?.let { "?$it" } ?: ""))
  val oauth = url.host == "github.com" && method == "POST" && form != null && url.query == null &&
    (path == "/login/device/code" || path == "/login/oauth/access_token")
  if (!api && !oauth) invalid()
  val allowed = if (api) apiHeaders else oauthHeaders
  val names = mutableSetOf<String>()
  val builder = Request.Builder().url(url).tag(ExchangeAttempt::class.java, ExchangeAttempt())
  var accept: String? = null
  var contentType: String? = null
  for ((key, value) in headers) {
    val name = key.lowercase(Locale.ROOT)
    if (name !in allowed || !names.add(name) || value.length > 4096 || value.any { it !in ' '..'~' } ||
      (name == "authorization" && !bearer.matches(value))) invalid()
    if (name == "accept") accept = value
    if (name == "content-type") contentType = value
    builder.header(name, value)
  }
  val ceiling = when { oauth -> DIAGNOSTIC; accept == RAW -> 10 * 1024 * 1024; else -> 8 * 1024 * 1024 }
  if (cap !in 0..ceiling) invalid()
  if (oauth) {
    if (form.length > 4096 || contentType != FORM || !validForm(path, form)) invalid()
    builder.post(form.toRequestBody(FORM.toMediaType()))
  } else {
    if ("authorization" !in names) invalid()
    builder.get()
  }
  return builder.build()
}

private fun validForm(path: String, form: String): Boolean {
  val values = mutableMapOf<String, String>()
  for (pair in form.split('&')) {
    val parts = pair.split('=', limit = 2)
    if (parts.size != 2 || values.put(parts[0], parts[1]) != null) return false
  }
  if (!clientId.matches(values["client_id"].orEmpty())) return false
  return if (path == "/login/device/code") values.keys == setOf("client_id") else when (values["grant_type"]) {
    "urn%3Aietf%3Aparams%3Aoauth%3Agrant-type%3Adevice_code" -> values.keys == setOf("client_id", "grant_type", "device_code") && deviceCode.matches(values["device_code"].orEmpty())
    "refresh_token" -> values.keys == setOf("client_id", "grant_type", "refresh_token") && refreshToken.matches(values["refresh_token"].orEmpty())
    else -> false
  }
}

/** One exchange, one pending pull, no queue of decoded chunks. */
internal class BoundedExchange(private val call: Call, private val successCap: Int) {
  private val lock = ReentrantLock()
  private var response: Response? = null
  private var remaining = 0
  private var started = false

  fun response(): Map<String, Any> = exclusive {
    if (started) throw BoundaryFailure("INVALID")
    started = true
    val reply = try { call.execute() } catch (refused: RefusedErrorBody) {
      // The interceptor already cancelled and detached; no body or stream is installed.
      return@exclusive mapOf("status" to refused.status, "headers" to refused.retryHeaders, "hasBody" to false)
    }
    response = reply
    if (call.isCanceled()) throw IOException("offline")
    val status = reply.code
    val safe = responseHeaders.mapNotNull { name -> reply.header(name)?.takeIf { it.length <= 16_384 }?.let { name to it } }.toMap()
    val hasBody = status == 200 || (status == 403 && safe["x-ratelimit-remaining"] != "0" && "retry-after" !in safe)
    remaining = initialLimit(status)
    if (!hasBody) cancel()
    mapOf("status" to status, "headers" to safe, "hasBody" to hasBody)
  }

  fun read(): ByteArray? = exclusive {
    val reply = response ?: throw BoundaryFailure("INVALID")
    val body = reply.body ?: throw BoundaryFailure("RESPONSE")
    if (remaining == initialLimit(reply.code) && body.contentLength() > remaining) throw BoundaryFailure("LIMIT")
    // Ask for at most the remaining budget + one sentinel byte. No overflow chunk crosses the bridge.
    val bytes = ByteArray(minOf(CHUNK, remaining + 1))
    val n = body.byteStream().read(bytes)
    if (call.isCanceled()) throw IOException("offline")
    if (n == -1) { closeBody(); null }
    else {
      if (n <= 0) throw BoundaryFailure("RESPONSE")
      if (n > remaining) throw BoundaryFailure("LIMIT")
      remaining -= n
      if (n == bytes.size) bytes else bytes.copyOf(n)
    }
  }

  private fun initialLimit(status: Int) = if (status == 403) DIAGNOSTIC else successCap

  fun cancel() {
    call.cancel()
    closeIfIdle()
  }

  private fun closeIfIdle() {
    if (lock.tryLock()) try { closeBody() } finally { lock.unlock() }
  }

  private fun closeBody() {
    val reply = response
    response = null
    // Suppress transport-specific diagnostics from closed/aborted sources.
    try { reply?.close() } catch (_: IOException) { }
  }

  private inline fun <T> exclusive(action: () -> T): T {
    if (!lock.tryLock()) {
      if (call.isCanceled()) throw IOException("offline")
      throw BoundaryFailure("BUSY")
    }
    try {
      if (call.isCanceled()) throw IOException("offline")
      return action()
    } catch (error: Exception) {
      call.cancel()
      closeBody()
      throw error
    } finally {
      lock.unlock()
      if (call.isCanceled()) closeIfIdle()
    }
  }
}
