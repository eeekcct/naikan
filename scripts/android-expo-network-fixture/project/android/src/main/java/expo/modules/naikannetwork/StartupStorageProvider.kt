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
  private var roots: MeasurementRoots? = null
  private var previous: WindowCheckpoint? = null
  private var stopped: Map<String, Number>? = null
  private var offlineMode: Boolean? = null

  @Synchronized fun arm(context: Context) {
    try {
      val layout = MeasurementRoots(context)
      roots = layout
      monitor = ReceiveMeasurement(layout).also { it.prepare() }
      handler.postDelayed(timeout, 30_000)
    } catch (_: Exception) { stop() } // No raw exception or path crosses the bridge.
  }

  private fun measurement() = monitor ?: throw BoundaryFailure("INVALID")
  @Synchronized fun ready() = measurement().ready()
  @Synchronized fun end() = measurement().end()
  @Synchronized fun result(): Map<String, Number>? {
    val result = measurement().result() ?: return null
    previous = result.endpoint
    return stop()
  }
  @Synchronized fun admit(offline: Boolean) {
    if (offlineMode == true || (offlineMode == false && offline)) throw BoundaryFailure("INVALID")
    offlineMode = offline
  }
  @Synchronized fun caseMeasurement(): ReceiveMeasurement {
    if (monitor != null) throw BoundaryFailure("INVALID")
    val endpoint = previous
    previous = null // Never let failed acquisition fall back to an older endpoint.
    return ReceiveMeasurement(roots ?: throw BoundaryFailure("INVALID"), endpoint)
  }
  @Synchronized fun recordCase(result: MeasurementResult) { previous = result.endpoint }
  @Synchronized fun stop(): Map<String, Number>? {
    handler.removeCallbacks(timeout)
    monitor?.let { stopped = it.stop().scalars + ObserveRead.summary() }
    monitor = null
    return stopped
  }
}
