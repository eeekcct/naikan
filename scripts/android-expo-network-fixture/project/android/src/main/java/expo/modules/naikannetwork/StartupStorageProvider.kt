package expo.modules.naikannetwork

import android.content.ContentProvider
import android.content.ContentValues
import android.content.Context
import android.database.Cursor
import android.net.Uri
import android.os.Handler
import android.os.Looper

// A non-exported initializer only; no content operations or network work.
class StartupStorageProvider : ContentProvider() {
  override fun onCreate(): Boolean {
    val ctx = context ?: return false
    StartupStorageObservation.arm(ctx)
    return true
  }

  override fun getType(uri: Uri): String? = null
  override fun query(uri: Uri, projection: Array<out String>?, selection: String?, selectionArgs: Array<out String>?,
    sortOrder: String?): Cursor? = null
  override fun insert(uri: Uri, values: ContentValues?): Uri? = null
  override fun delete(uri: Uri, selection: String?, selectionArgs: Array<out String>?): Int = 0
  override fun update(uri: Uri, values: ContentValues?, selection: String?, selectionArgs: Array<out String>?): Int = 0
}

internal object StartupStorageObservation {
  private val handler = Handler(Looper.getMainLooper())
  private val timeout = Runnable { stop() }
  private var monitor: ReceiveMeasurement? = null
  private var complete = false
  private var offlineMode: Boolean? = null

  @Synchronized fun arm(context: Context) {
    try {
      monitor = ReceiveMeasurement(context).also { created ->
        try { created.prepare() } catch (e: Exception) { created.close(); throw e }
      }
      handler.postDelayed(timeout, 30_000)
    } catch (_: Exception) { stop() } // Expose only unavailable evidence, not an exception or path.
  }

  private fun measurement() = monitor ?: throw BoundaryFailure("INVALID")
  @Synchronized fun ready() = measurement().ready()
  @Synchronized fun end() = measurement().end()
  @Synchronized fun result(): Map<String, Any>? {
    val summary = measurement().result() ?: return null
    stop() // Never overlap native FileObserver instances over the same roots.
    complete = true
    return summary + ObserveRead.summary()
  }
  @Synchronized fun admit(offline: Boolean) {
    if (!complete || offlineMode == true || (offlineMode == false && offline)) throw BoundaryFailure("INVALID")
    offlineMode = offline
  }
  @Synchronized fun stop() {
    handler.removeCallbacks(timeout)
    monitor?.close()
    monitor = null
  }
}
