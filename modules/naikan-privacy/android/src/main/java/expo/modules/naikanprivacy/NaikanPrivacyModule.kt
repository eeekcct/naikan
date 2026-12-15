package expo.modules.naikanprivacy

import android.app.Activity
import android.content.Context
import android.graphics.Rect
import android.os.Handler
import android.os.Looper
import android.os.SystemClock
import android.view.ViewTreeObserver
import android.view.View
import android.view.ViewGroup
import android.widget.FrameLayout
import expo.modules.kotlin.AppContext
import expo.modules.kotlin.views.ExpoView
import expo.modules.kotlin.functions.Queues
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import java.util.WeakHashMap
import java.util.UUID
import java.util.concurrent.ConcurrentHashMap

// All state and view operations run on Android's main thread. Activity lifecycle
// hooks are installed by the config plugin, independently of the JS scheduler.
object PrivacyCover {
  private class State(val generation: Long) {
    var cover: View? = null
    val accessibility = mutableMapOf<View, Int>()
  }
  private val states = WeakHashMap<Activity, State>()
  private var nextGeneration = 0L
  private val leases = PrivacyLeaseState(SystemClock::elapsedRealtime, System::currentTimeMillis)
  private val handler = Handler(Looper.getMainLooper())
  val observers = ConcurrentHashMap<String, (Map<String, Any>) -> Unit>()
  val cancelObservers = ConcurrentHashMap<String, (String) -> Unit>()
  private fun state(a: Activity) = states.getOrPut(a) { State(++nextGeneration) }
  fun activityState(): Map<String, Any> = mapOf("revision" to leases.revision, "active" to leases.active)
  // Dispatch after the native lifecycle callback returns so React can attach
  // its current Activity. Coalescing is safe: every revision invalidates tickets.
  private fun notifyChanged() {
    handler.post {
      val snapshot = activityState()
      observers.values.forEach { observer -> runCatching { observer(snapshot) } }
    }
  }

  // The cover sits above React, including its repository loading status.
  // Keep the background snapshot neutral and update a reused cover on resume.
  private fun updateStatus(a: Activity, s: State, cover: View) {
    val loading = leases.isActive(s.generation)
    val status = requireNotNull(cover.findViewById<View>(R.id.naikan_cover_status))
    status.visibility = if (loading) View.VISIBLE else View.GONE
    val cancel = requireNotNull(cover.findViewById<View>(R.id.naikan_cover_cancel))
    val request = leases.pendingOpening(s.generation)
    cancel.visibility = if (request != null) View.VISIBLE else View.GONE
    cancel.setOnClickListener {
      if (request == null) return@setOnClickListener
      val notify = cancelObservers[request.owner] ?: return@setOnClickListener
      // Block stale releases before notifying JS. Only the safe index gate
      // may remove the cover after the active request has been aborted.
      if (leases.cancelOpening(s.generation, request)) {
        cancel.visibility = View.GONE
        notify(request.id)
      }
    }
    val title = a.getString(R.string.naikan_cover_title)
    cover.contentDescription = if (loading) "$title, ${a.getString(R.string.naikan_cover_loading)}" else title
  }
  private fun show(a: Activity, s: State) {
    s.cover?.let { cover ->
      updateStatus(a, s, cover)
      a.window.decorView.invalidate()
      return
    }
    val decor = a.window.decorView as ViewGroup
    for (i in 0 until decor.childCount) {
      val child = decor.getChildAt(i)
      s.accessibility[child] = child.importantForAccessibility
      child.importantForAccessibility = View.IMPORTANT_FOR_ACCESSIBILITY_NO_HIDE_DESCENDANTS
    }
    val cover = a.layoutInflater.inflate(R.layout.naikan_cover, decor, false)
    cover.elevation = 10000f
    updateStatus(a, s, cover)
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
    val changed = leases.resume(s.generation)
    if (changed && leases.hasLease) {
      // Decide before the first resumed frame, without waiting for JS or GitHub.
      if (leases.canResumeImmediately(s.generation, observers.keys)) hide(s) else show(a, s)
    }
    if (changed) notifyChanged()
  }
  fun paused(a: Activity) {
    val s = state(a)
    val changed = leases.pause(s.generation)
    if (leases.hasLease) show(a, s)
    if (changed) notifyChanged()
  }
  fun destroyed(a: Activity) {
    states.remove(a)?.let { s ->
      if (leases.pause(s.generation)) notifyChanged()
      hide(s)
    }
  }
  fun arm(a: Activity, owner: String, expiresAt: Long): String {
    val s = state(a)
    val id = leases.arm(s.generation, owner, expiresAt)
    show(a, s)
    return id
  }
  fun ticket(a: Activity, lease: String): Int = leases.ticket(state(a).generation, lease)
  fun release(a: Activity, lease: String, epoch: Int): Boolean {
    val s = state(a)
    if (!leases.release(s.generation, lease, epoch)) return false
    hide(s)
    return true
  }
  fun seal(a: Activity?, lease: String) {
    if (leases.seal(lease) && a != null) show(a, state(a))
  }
  fun gateTicket(a: Activity, lease: String, owner: String): Int =
    leases.gateTicket(state(a).generation, lease, owner)
  fun clearAtGate(a: Activity, lease: String, owner: String, ticket: Int) {
    val s = state(a)
    if (leases.clearAtGate(s.generation, lease, owner, ticket)) hide(s)
  }
}

// This marker exists only in a focused, nonprivate index root. Wait for a
// native pre-draw after layout, then the next animation frame, not JS RAFs.
class PrivacyGateView(context: Context, private val host: AppContext) : ExpoView(context, host) {
  private var lease: String? = null
  private var owner = ""
  private var pending = false
  private var observer: ViewTreeObserver? = null
  private fun eligible(activity: Activity) = isAttachedToWindow && isShown && width > 0 && height > 0 &&
    rootView === activity.window.decorView && windowVisibility == View.VISIBLE && getGlobalVisibleRect(Rect())
  private val listener = ViewTreeObserver.OnPreDrawListener {
    val id = lease
    val activity = host.currentActivity
    val runtime = owner
    if (!pending && id != null && activity != null && eligible(activity)) {
      val ticket = PrivacyCover.gateTicket(activity, id, runtime)
      if (ticket >= 0) {
        pending = true
        postOnAnimation {
          pending = false
          if (lease == id && owner == runtime && eligible(activity) && host.currentActivity === activity)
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
    pending = false
    super.onDetachedFromWindow()
  }
}

class NaikanPrivacyModule : Module() {
  private val runtimeId = UUID.randomUUID().toString()
  private val observer: (Map<String, Any>) -> Unit = { snapshot -> sendEvent("onPrivacyActivityChanged", snapshot) }
  private fun activity() = appContext.currentActivity ?: error("Activity unavailable")
  override fun definition() = ModuleDefinition {
    Name("NaikanPrivacy")
    Events("onPrivacyActivityChanged", "onOpeningCancelled")
    OnStartObserving("onOpeningCancelled") {
      PrivacyCover.cancelObservers[runtimeId] = { id -> sendEvent("onOpeningCancelled", mapOf("id" to id)) }
    }
    OnStopObserving("onOpeningCancelled") { PrivacyCover.cancelObservers.remove(runtimeId) }
    OnStartObserving("onPrivacyActivityChanged") { PrivacyCover.observers[runtimeId] = observer }
    OnStopObserving("onPrivacyActivityChanged") { PrivacyCover.observers.remove(runtimeId) }
    OnDestroy {
      PrivacyCover.observers.remove(runtimeId)
      PrivacyCover.cancelObservers.remove(runtimeId)
    }
    AsyncFunction("activityState") { PrivacyCover.activityState() }.runOnQueue(Queues.MAIN)
    AsyncFunction("arm") { expiresAt: Double -> PrivacyCover.arm(activity(), runtimeId, expiresAt.toLong()) }.runOnQueue(Queues.MAIN)
    AsyncFunction("ticket") { lease: String -> PrivacyCover.ticket(activity(), lease) }.runOnQueue(Queues.MAIN)
    AsyncFunction("release") { lease: String, epoch: Int -> PrivacyCover.release(activity(), lease, epoch) }.runOnQueue(Queues.MAIN)
    AsyncFunction("seal") { lease: String -> PrivacyCover.seal(appContext.currentActivity, lease) }.runOnQueue(Queues.MAIN)
    View(PrivacyGateView::class) {
      Prop("lease") { view: PrivacyGateView, lease: String? -> view.configure(lease, runtimeId) }
    }
  }
}
