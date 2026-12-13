package expo.modules.naikancipher

import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import java.util.UUID
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey
import javax.crypto.spec.GCMParameterSpec

// Session keys are process-memory only; no credentials or filesystem access.
class NaikanCipherModule : Module() {
  private val lock = Any()
  private var key: SecretKey? = null
  private var handle: String? = null
  private val limit = 4 * 1024 * 1024

  private fun active(id: String): SecretKey {
    require(handle == id) { "Cipher session closed" }
    return key ?: error("Cipher session closed")
  }
  private fun clear() {
    key = null
    handle = null
  }
  override fun definition() = ModuleDefinition {
    Name("NaikanCipher")
    AsyncFunction("create") {
      synchronized(lock) {
        check(key == null) { "Cipher session already active" }
        val generator = KeyGenerator.getInstance("AES")
        generator.init(256)
        key = generator.generateKey()
        val id = UUID.randomUUID().toString()
        handle = id
        id
      }
    }
    AsyncFunction("seal") { id: String, data: ByteArray, aad: ByteArray ->
      synchronized(lock) {
        require(data.size <= limit && aad.size in 1..1024) { "Cipher size limit" }
        val cipher = Cipher.getInstance("AES/GCM/NoPadding")
        cipher.init(Cipher.ENCRYPT_MODE, active(id))
        val iv = cipher.iv
        require(iv.size == 12) { "Unsupported GCM nonce" }
        cipher.updateAAD(aad)
        val encrypted = cipher.doFinal(data)
        require(encrypted.size == data.size + 16) { "Unsupported GCM tag" }
        iv + encrypted
      }
    }
    AsyncFunction("open") { id: String, data: ByteArray, aad: ByteArray ->
      synchronized(lock) {
        require(data.size in 28..(limit + 28) && aad.size in 1..1024) { "Cipher size limit" }
        val cipher = Cipher.getInstance("AES/GCM/NoPadding")
        cipher.init(Cipher.DECRYPT_MODE, active(id), GCMParameterSpec(128, data.copyOfRange(0, 12)))
        cipher.updateAAD(aad)
        cipher.doFinal(data, 12, data.size - 12)
      }
    }
    AsyncFunction("destroy") { id: String ->
      synchronized(lock) {
        if (id == handle) clear()
      }
    }
    OnDestroy { synchronized(lock) { clear() } }
  }
}
