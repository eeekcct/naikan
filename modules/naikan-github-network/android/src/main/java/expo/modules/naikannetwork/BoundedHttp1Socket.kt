package expo.modules.naikannetwork

import java.io.BufferedInputStream
import java.io.IOException
import java.io.InputStream
import java.io.OutputStream
import java.net.InetAddress
import java.net.Socket
import java.net.SocketAddress
import javax.net.ssl.HandshakeCompletedListener
import javax.net.ssl.SSLParameters
import javax.net.ssl.SSLSession
import javax.net.ssl.SSLSocket
import javax.net.ssl.SSLSocketFactory
import okhttp3.Protocol
import okhttp3.internal.platform.Platform

// OkHttp 4.9.2 reads unbounded chunk-size/extension lines from its BufferedSource.
// Bound the bytes *before* that source, without implementing another HTTP transport.
internal class BoundedHttp1SocketFactory(private val delegate: SSLSocketFactory) : SSLSocketFactory() {
  override fun createSocket(tcp: Socket, host: String, port: Int, autoClose: Boolean): Socket {
    if (!autoClose) throw IOException("offline")
    val socket = delegate.createSocket(tcp, host, port, true) as? SSLSocket ?: throw IOException("offline")
    return BoundedHttp1Socket(tcp, socket, host)
  }

  override fun getDefaultCipherSuites(): Array<String> = delegate.defaultCipherSuites
  override fun getSupportedCipherSuites(): Array<String> = delegate.supportedCipherSuites
  override fun createSocket(): Socket = throw IOException("offline")
  override fun createSocket(host: String, port: Int): Socket = throw IOException("offline")
  override fun createSocket(host: String, port: Int, local: InetAddress, localPort: Int): Socket = throw IOException("offline")
  override fun createSocket(address: InetAddress, port: Int): Socket = throw IOException("offline")
  override fun createSocket(address: InetAddress, port: Int, local: InetAddress, localPort: Int): Socket = throw IOException("offline")
}

internal class BoundedHttp1Socket(private val tcp: Socket, private val tls: SSLSocket, private val host: String) : SSLSocket() {
  private val input by lazy { BoundedHttp1Input(tls.inputStream, tcp) }
  private var negotiated: String? = null
  fun admitBody(chunked: Boolean) = input.admitBody(chunked)

  override fun startHandshake() {
    // On Android the platform adapter recognizes the provider's socket, not this wrapper.
    // Apply the same pinned SNI/ALPN logic to that socket after OkHttp applies ConnectionSpec.
    val platform = Platform.get()
    try {
      platform.configureTlsExtensions(tls, host, listOf(Protocol.HTTP_1_1))
      tls.startHandshake()
      val protocol = platform.getSelectedProtocol(tls)
      if (protocol != null && protocol != "http/1.1") throw IOException("offline")
      negotiated = protocol
    } finally {
      platform.afterHandshake(tls)
    }
  }

  override fun getInputStream(): InputStream = input
  override fun getOutputStream(): OutputStream = tls.outputStream
  override fun close() { try { tcp.close() } finally { tls.close() } }
  override fun isClosed(): Boolean = tcp.isClosed || tls.isClosed
  override fun isInputShutdown(): Boolean = tls.isInputShutdown
  override fun isOutputShutdown(): Boolean = tls.isOutputShutdown
  override fun isConnected(): Boolean = tls.isConnected
  override fun getRemoteSocketAddress(): SocketAddress? = tls.remoteSocketAddress
  override fun getSoTimeout(): Int = tls.soTimeout
  override fun setSoTimeout(timeout: Int) { tls.soTimeout = timeout }
  override fun getSession(): SSLSession = tls.session
  override fun getSSLParameters(): SSLParameters = tls.sslParameters
  override fun setSSLParameters(parameters: SSLParameters) { tls.sslParameters = parameters }
  override fun getApplicationProtocol(): String? = negotiated
  override fun getSupportedCipherSuites(): Array<String> = tls.supportedCipherSuites
  override fun getEnabledCipherSuites(): Array<String> = tls.enabledCipherSuites
  override fun setEnabledCipherSuites(suites: Array<String>) { tls.enabledCipherSuites = suites }
  override fun getSupportedProtocols(): Array<String> = tls.supportedProtocols
  override fun getEnabledProtocols(): Array<String> = tls.enabledProtocols
  override fun setEnabledProtocols(protocols: Array<String>) { tls.enabledProtocols = protocols }
  override fun addHandshakeCompletedListener(listener: HandshakeCompletedListener) = tls.addHandshakeCompletedListener(listener)
  override fun removeHandshakeCompletedListener(listener: HandshakeCompletedListener) = tls.removeHandshakeCompletedListener(listener)
  override fun getUseClientMode(): Boolean = tls.useClientMode
  override fun setUseClientMode(mode: Boolean) { tls.useClientMode = mode }
  override fun getNeedClientAuth(): Boolean = tls.needClientAuth
  override fun setNeedClientAuth(need: Boolean) { tls.needClientAuth = need }
  override fun getWantClientAuth(): Boolean = tls.wantClientAuth
  override fun setWantClientAuth(want: Boolean) { tls.wantClientAuth = want }
  override fun getEnableSessionCreation(): Boolean = tls.enableSessionCreation
  override fun setEnableSessionCreation(enabled: Boolean) { tls.enableSessionCreation = enabled }
}

private const val HEADER_BYTES = 256 * 1024 // Includes status, CRLFs and any informational responses.
private const val CHUNK_LINE_BYTES = 1024 // Includes extensions and CRLF.
private const val CHUNK_METADATA_BYTES = 256 * 1024 // Cumulative size lines and framing delimiters.

/** Single-reader framing guard. Buffering is fixed; it does not retain or publish a response. */
private class BoundedHttp1Input(raw: InputStream, private val tcp: Socket) : InputStream() {
  private enum class Phase { HEADERS, RAW, SIZE, DATA, DELIMITER, TERMINATOR, DONE, FAILED }
  private var phase = Phase.HEADERS
  // TLS can read ahead into this fixed window, but Okio gets only the current framing unit.
  private val source = BufferedInputStream(raw, 8192)
  private val metadata = ByteArray(CHUNK_LINE_BYTES)
  private val single = ByteArray(1)
  private var headerBytes = HEADER_BYTES
  private var chunkMetadataBytes = CHUNK_METADATA_BYTES
  private var headerLineBytes = 0
  private var atBlankLine = false
  private var afterCr = false
  private var pending = 0
  private var emitted = 0
  private var payload = 0L

  fun admitBody(chunked: Boolean) {
    if (phase != Phase.HEADERS || !atBlankLine) refuse()
    phase = if (chunked) Phase.SIZE else Phase.RAW
  }

  override fun read(): Int = if (read(single, 0, 1) < 0) -1 else single[0].toInt() and 255

  override fun read(target: ByteArray, offset: Int, length: Int): Int {
    if (offset < 0 || length < 0 || length > target.size - offset) throw IndexOutOfBoundsException()
    if (length == 0) return 0
    if (tcp.isClosed) throw IOException("offline")
    if (pending > emitted) return emit(target, offset, length)
    return when (phase) {
      Phase.HEADERS -> readHeaderLine(target, offset, length)
      Phase.RAW -> source.read(target, offset, minOf(length, 8192))
      Phase.SIZE -> {
        readChunkSize()
        phase = if (payload == 0L) Phase.TERMINATOR else Phase.DATA
        emit(target, offset, length)
      }
      Phase.DATA -> {
        val count = source.read(target, offset, minOf(length.toLong(), payload, 8192L).toInt())
        if (count <= 0) refuse()
        payload -= count
        if (payload == 0L) phase = Phase.DELIMITER
        count
      }
      Phase.DELIMITER, Phase.TERMINATOR -> {
        // No trailers are admitted. No metadata read can cross into a later response.
        if (nextMetadata() != 13 || nextMetadata() != 10) refuse()
        phase = if (phase == Phase.DELIMITER) Phase.SIZE else Phase.DONE
        metadata[0] = 13
        metadata[1] = 10
        emitted = 0
        pending = 2
        emit(target, offset, length)
      }
      Phase.DONE -> -1
      Phase.FAILED -> refuse()
    }
  }

  private fun readHeaderLine(target: ByteArray, offset: Int, length: Int): Int {
    for (i in 0 until length) {
      if (headerBytes-- <= 0) refuse()
      val byte = source.read()
      if (byte < 0 || (byte == 10) != afterCr) refuse()
      target[offset + i] = byte.toByte()
      if (byte == 10) {
        atBlankLine = headerLineBytes == 1 // Only the CR preceded this LF.
        headerLineBytes = 0
        afterCr = false
        // Never prefetch body bytes into Okio before the network interceptor chooses framing.
        return i + 1
      }
      atBlankLine = false
      headerLineBytes++
      afterCr = byte == 13
    }
    return length
  }

  private fun readChunkSize() {
    var size = 0L
    var digits = 0
    var extension = false
    emitted = 0
    pending = 0
    while (pending < metadata.size) {
      val byte = nextMetadata()
      metadata[pending++] = byte.toByte()
      if (byte == 13) {
        if (digits == 0 || pending == metadata.size || nextMetadata() != 10) refuse()
        metadata[pending++] = 10
        payload = size
        return
      }
      if (byte !in 32..126) refuse()
      if (!extension && byte == 59 && digits != 0) extension = true // ';', ignored by the pinned codec.
      else if (!extension) {
        val nibble = when (byte) {
          in 48..57 -> byte - 48
          in 65..70 -> byte - 55
          in 97..102 -> byte - 87
          else -> refuse()
        }
        if (++digits > 16 || size > (Long.MAX_VALUE - nibble) / 16) refuse()
        size = size * 16 + nibble
      }
    }
    refuse()
  }

  private fun nextMetadata(): Int {
    if (chunkMetadataBytes-- <= 0) refuse()
    return source.read().also { if (it < 0) refuse() }
  }

  private fun emit(target: ByteArray, offset: Int, length: Int): Int {
    val count = minOf(length, pending - emitted)
    metadata.copyInto(target, offset, emitted, emitted + count)
    emitted += count
    return count
  }

  private fun refuse(): Nothing {
    phase = Phase.FAILED
    try { tcp.close() } catch (_: IOException) { }
    throw BoundaryFailure("RESPONSE")
  }
}
