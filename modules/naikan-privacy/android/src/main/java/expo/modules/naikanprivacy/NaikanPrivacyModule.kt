package expo.modules.naikanprivacy

import android.app.Activity
import android.graphics.Color
import android.view.View
import android.view.ViewGroup
import android.widget.FrameLayout
import android.widget.TextView
import android.view.Gravity
import expo.modules.kotlin.functions.Queues
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import java.util.WeakHashMap

// All state and view operations run on Android's main thread. Activity lifecycle
// hooks are installed by the config plugin, independently of the JS scheduler.
object PrivacyCover {
  private class State {
    var resumed = false
    var cover: View? = null
    val accessibility = mutableMapOf<View, Int>()
  }
  private val states = WeakHashMap<Activity, State>()
  private var nextLease = 0L
  // A recreated Activity must inherit the outstanding cover, not an unlocked state.
  private var leaseId = ""
  private var epoch = 0
  private fun state(a: Activity) = states.getOrPut(a) { State() }

  private fun contentDescriptionFor(a: Activity) =
    if (a.resources.configuration.locales[0].language == "ja") "アクセス権を確認中" else "Checking access"
  private fun show(a: Activity, s: State) {
    if (s.cover != null) return
    val decor = a.window.decorView as ViewGroup
    for (i in 0 until decor.childCount) {
      val child = decor.getChildAt(i)
      s.accessibility[child] = child.importantForAccessibility
      child.importantForAccessibility = View.IMPORTANT_FOR_ACCESSIBILITY_NO_HIDE_DESCENDANTS
    }
    val cover = FrameLayout(a).apply {
      setBackgroundColor(Color.BLACK)
      isClickable = true
      isFocusable = true
      importantForAccessibility = View.IMPORTANT_FOR_ACCESSIBILITY_YES
      contentDescription = if (resources.configuration.locales[0].language == "ja") "アクセス権を確認中" else "Checking access"
      elevation = 10000f
      addView(TextView(a).apply {
        text = contentDescriptionFor(a)
        setTextColor(Color.WHITE)
        gravity = Gravity.CENTER
      }, FrameLayout.LayoutParams(-1, -1))
    }
    decor.addView(cover, FrameLayout.LayoutParams(-1, -1))
    cover.bringToFront()
    s.cover = cover
  }
  private fun hide(s: State) {
    val cover = s.cover ?: return
    (cover.parent as? ViewGroup)?.removeView(cover)
    s.cover = null
    s.accessibility.forEach { (view, value) -> view.importantForAccessibility = value }
    s.accessibility.clear()
  }
  fun resumed(a: Activity) {
    val s = state(a)
    s.resumed = true
    if (leaseId.isNotEmpty()) show(a, s)
  }
  fun paused(a: Activity) {
    val s = state(a)
    s.resumed = false
    epoch++
    if (leaseId.isNotEmpty()) show(a, s)
  }
  fun destroyed(a: Activity) { states.remove(a)?.let { hide(it) } }
  fun arm(a: Activity): String {
    val s = state(a)
    check(s.resumed) { "Activity is not active" }
    leaseId = (++nextLease).toString()
    epoch++
    show(a, s)
    return leaseId
  }
  fun ticket(a: Activity, lease: String): Int {
    val s = state(a)
    return if (s.resumed && leaseId == lease) epoch else -1
  }
  fun release(a: Activity, lease: String, epoch: Int): Boolean {
    val s = state(a)
    if (!s.resumed || leaseId != lease || this.epoch != epoch) return false
    hide(s)
    return true
  }
  fun seal(a: Activity, lease: String) {
    val s = state(a)
    if (leaseId != lease) return
    epoch++
    show(a, s)
  }
  // Called only by the focused, laid-out connection gate, never on abort alone.
  fun clear(a: Activity, lease: String): Boolean {
    val s = state(a)
    if (!s.resumed || leaseId != lease) return false
    leaseId = ""
    epoch++
    hide(s)
    return true
  }
}

class NaikanPrivacyModule : Module() {
  private fun activity() = appContext.currentActivity ?: error("Activity unavailable")
  override fun definition() = ModuleDefinition {
    Name("NaikanPrivacy")
    AsyncFunction("arm") { PrivacyCover.arm(activity()) }.runOnQueue(Queues.MAIN)
    AsyncFunction("ticket") { lease: String -> PrivacyCover.ticket(activity(), lease) }.runOnQueue(Queues.MAIN)
    AsyncFunction("release") { lease: String, epoch: Int -> PrivacyCover.release(activity(), lease, epoch) }.runOnQueue(Queues.MAIN)
    AsyncFunction("seal") { lease: String -> PrivacyCover.seal(activity(), lease) }.runOnQueue(Queues.MAIN)
    AsyncFunction("clear") { lease: String -> PrivacyCover.clear(activity(), lease) }.runOnQueue(Queues.MAIN)
  }
}
