package expo.modules.naikanprivacy

import android.app.Activity
import android.content.Context
import android.graphics.Rect
import android.view.ViewTreeObserver
import android.graphics.Color
import android.view.View
import android.view.ViewGroup
import android.widget.FrameLayout
import android.widget.TextView
import android.view.Gravity
import expo.modules.kotlin.AppContext
import expo.modules.kotlin.views.ExpoView
import expo.modules.kotlin.functions.Queues
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import java.util.WeakHashMap
import java.util.UUID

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
  private var leaseOwner = ""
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
  fun arm(a: Activity, owner: String): String {
    val s = state(a)
    check(s.resumed) { "Activity is not active" }
    leaseId = (++nextLease).toString()
    leaseOwner = owner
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
  // A native marker in the focused safe root is the only route for clearing
  // a closed lease. Empty lease may recover a previous JS runtime, never the
  // currently active runtime's lease. Match the epoch again after traversal.
  fun gateTicket(a: Activity, lease: String, owner: String): Int {
    val s = state(a)
    val matches = if (lease.isEmpty()) leaseId.isNotEmpty() && leaseOwner != owner
                  else leaseId == lease && leaseOwner == owner
    return if (s.resumed && matches) epoch else -1
  }
  fun clearAtGate(a: Activity, lease: String, owner: String, ticket: Int) {
    if (ticket < 0 || gateTicket(a, lease, owner) != ticket) return
    leaseId = ""
    leaseOwner = ""
    epoch++
    hide(state(a))
  }
}

// This marker exists only in a focused, nonprivate index root. Wait for a
// native pre-draw after layout, then the next animation frame, not JS RAFs.
class PrivacyGateView(context: Context, private val host: AppContext) : ExpoView(context, host) {
  private var lease: String? = null
  private var owner = ""
  private var pending = false
  private var observer: ViewTreeObserver? = null
  private fun eligible() = isAttachedToWindow && isShown && width > 0 && height > 0 &&
    windowVisibility == View.VISIBLE && getGlobalVisibleRect(Rect())
  private val listener = ViewTreeObserver.OnPreDrawListener {
    val id = lease
    val activity = host.currentActivity
    val runtime = owner
    if (!pending && id != null && activity != null && eligible()) {
      val ticket = PrivacyCover.gateTicket(activity, id, runtime)
      if (ticket >= 0) {
        pending = true
        postOnAnimation {
          pending = false
          if (lease == id && owner == runtime && eligible() && host.currentActivity === activity)
            PrivacyCover.clearAtGate(activity, id, runtime, ticket)
        }
      }
    }
    true
  }
  fun configure(value: String?, runtime: String) {
    lease = value
    owner = runtime
    invalidate()
  }
  override fun onAttachedToWindow() {
    super.onAttachedToWindow()
    observer = viewTreeObserver.also { it.addOnPreDrawListener(listener) }
  }
  override fun onDetachedFromWindow() {
    observer?.let { if (it.isAlive) it.removeOnPreDrawListener(listener) }
    observer = null
    super.onDetachedFromWindow()
  }
}

class NaikanPrivacyModule : Module() {
  private val runtimeId = UUID.randomUUID().toString()
  private fun activity() = appContext.currentActivity ?: error("Activity unavailable")
  override fun definition() = ModuleDefinition {
    Name("NaikanPrivacy")
    AsyncFunction("arm") { PrivacyCover.arm(activity(), runtimeId) }.runOnQueue(Queues.MAIN)
    AsyncFunction("ticket") { lease: String -> PrivacyCover.ticket(activity(), lease) }.runOnQueue(Queues.MAIN)
    AsyncFunction("release") { lease: String, epoch: Int -> PrivacyCover.release(activity(), lease, epoch) }.runOnQueue(Queues.MAIN)
    AsyncFunction("seal") { lease: String -> PrivacyCover.seal(activity(), lease) }.runOnQueue(Queues.MAIN)
    View(PrivacyGateView::class) {
      Prop("lease") { view: PrivacyGateView, lease: String? -> view.configure(lease, runtimeId) }
    }
  }
}
