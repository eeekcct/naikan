package expo.modules.naikanpdf

import android.graphics.Bitmap
import android.graphics.Color
import android.graphics.Matrix
import android.graphics.pdf.PdfRenderer
import android.os.ParcelFileDescriptor
import android.util.Base64
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import java.io.ByteArrayOutputStream
import java.io.File
import kotlin.math.max
import kotlin.math.min

class NaikanPdfModule : Module() {
  private val renderLock = Any()
  override fun definition() = ModuleDefinition {
    Name("NaikanPdf")
    AsyncFunction("renderPage") { encoded: String, index: Int ->
      synchronized(renderLock) {
        require(encoded.length <= 699052 && index in 0..199) { "PDF preview limit exceeded" }
        val bytes = Base64.decode(encoded, Base64.NO_WRAP)
        require(bytes.size in 16..524288) { "PDF preview limit exceeded" }
        require(String(bytes.copyOfRange(0, 5), Charsets.US_ASCII) == "%PDF-") { "Invalid PDF" }
        val cache = appContext.reactContext?.cacheDir ?: error("Cache unavailable")
        val file = File.createTempFile("naikan-pdf-", ".pdf", cache)
        try {
          file.writeBytes(bytes)
          val fd = ParcelFileDescriptor.open(file, ParcelFileDescriptor.MODE_READ_ONLY)
          val renderer = try { PdfRenderer(fd) } catch (failure: Throwable) { fd.close(); throw failure }
          // PdfRenderer owns the descriptor after construction.
          renderer.use { renderer ->
              val count = renderer.pageCount
              require(count in 1..200 && index < count) { "PDF page limit exceeded" }
              renderer.openPage(index).use { page ->
                require(page.width > 0 && page.height > 0) { "Invalid PDF page" }
                val scale = min(2f, min(768f / page.width, 1024f / page.height))
                val width = max(1, (page.width * scale).toInt())
                val height = max(1, (page.height * scale).toInt())
                val bitmap = Bitmap.createBitmap(width, height, Bitmap.Config.ARGB_8888)
                try {
                  bitmap.eraseColor(Color.WHITE)
                  val transform = Matrix().apply { setScale(scale, scale) }
                  page.render(bitmap, null, transform, PdfRenderer.Page.RENDER_MODE_FOR_DISPLAY)
                  val output = ByteArrayOutputStream()
                  check(bitmap.compress(Bitmap.CompressFormat.PNG, 100, output))
                  require(output.size() <= 4 * 1024 * 1024) { "PDF page output too large" }
                  mapOf("base64" to Base64.encodeToString(output.toByteArray(), Base64.NO_WRAP), "width" to width, "height" to height, "count" to count)
                } finally { bitmap.recycle() }
              }
          }
        } finally { bytes.fill(0); file.delete() }
      }
    }
  }
}
