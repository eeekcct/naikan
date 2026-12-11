package expo.modules.naikanstorage;

import android.app.Activity;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.os.Build;
import android.os.Handler;
import android.os.Looper;
import android.os.PowerManager;
import android.view.ViewTreeObserver;
import android.view.WindowManager;
import java.io.IOException;
import java.util.concurrent.atomic.AtomicLong;
import java.util.function.Supplier;

/** Native source for disclosure admission; no JS AppState or positive default. */
final class AndroidPrivateLifecycle {
  private final Handler main = new Handler(Looper.getMainLooper());
  private final Context context;
  private final Runnable changed;
  private final Runnable tick;
  private final ViewTreeObserver.OnWindowFocusChangeListener focus;
  private final BroadcastReceiver screen;
  private final AtomicLong epoch = new AtomicLong();
  private long next; // Main thread only.
  private volatile boolean destroyed;
  private Activity activity;
  private ViewTreeObserver observer;
  private boolean receiverRegistered;
  private boolean awaitingScreenOn;

  AndroidPrivateLifecycle(Context context, Runnable changed) {
    this.context = context;
    this.changed = changed;
    tick = this::poll;
    focus = hasFocus -> {
      if (!hasFocus) set(false);
      else sampleOnMain();
    };
    screen = new BroadcastReceiver() {
      @Override public void onReceive(Context ignored, Intent intent) {
        String action = intent.getAction();
        if (Intent.ACTION_SCREEN_OFF.equals(action)) {
          awaitingScreenOn = true;
          set(false);
        } else if (Intent.ACTION_SCREEN_ON.equals(action) || Intent.ACTION_USER_PRESENT.equals(action)) {
          awaitingScreenOn = false;
          sampleOnMain();
        }
      }
    };
  }

  // Recheck the OS lock/power state even if its invalidation event has not reached JS.
  long stamp() {
    long before = epoch.get();
    if (before == 0 || destroyed) return 0;
    if (!deviceReady()) {
      // A sampled denial must retire the epoch even if the device becomes ready again before a broadcast.
      if (epoch.compareAndSet(before, 0)) main.post(changed);
      return 0;
    }
    return epoch.get() == before ? before : 0L;
  }

  void resume(Supplier<Activity> currentResumedActivity) {
    onMain(() -> {
      detach();
      if (destroyed || Build.VERSION.SDK_INT < 33) return;
      activity = currentResumedActivity.get();
      if (activity == null || activity.isFinishing() || activity.isDestroyed()) { activity = null; return; }
      try {
        // Apply before the first positive epoch; protect Recents even if JS is stalled.
        var window = activity.getWindow();
        window.addFlags(WindowManager.LayoutParams.FLAG_SECURE);
        observer = window.getDecorView().getViewTreeObserver();
        observer.addOnWindowFocusChangeListener(focus);
        var filter = new IntentFilter(Intent.ACTION_SCREEN_OFF);
        filter.addAction(Intent.ACTION_SCREEN_ON);
        filter.addAction(Intent.ACTION_USER_PRESENT);
        context.registerReceiver(screen, filter, Context.RECEIVER_NOT_EXPORTED);
        receiverRegistered = true;
        poll();
      } catch (RuntimeException failure) { detach(); }
    });
  }

  void pause() {
    onMain(this::detach);
  }

  void destroy() {
    destroyed = true;
    pause();
  }

  private void poll() {
    sampleOnMain();
    if (!destroyed && receiverRegistered) main.postDelayed(tick, 200);
  }

  private void sampleOnMain() {
    try {
      set(!destroyed && !awaitingScreenOn && receiverRegistered && activity != null &&
          !activity.isFinishing() && !activity.isDestroyed() && activity.hasWindowFocus() && deviceReady());
    } catch (RuntimeException failure) { set(false); }
  }

  private boolean deviceReady() {
    try {
      var power = context.getSystemService(PowerManager.class);
      if (power == null || !power.isInteractive()) return false;
      AndroidPrivateStorage.requireUnlocked(context);
      return true;
    } catch (IOException | RuntimeException unknown) { return false; }
  }

  private void set(boolean active) {
    long before = epoch.get();
    if (active == (before != 0)) return;
    if (active && next == 9_007_199_254_740_991L) return;
    if (!epoch.compareAndSet(before, active ? ++next : 0)) return;
    changed.run();
  }

  private void detach() {
    set(false);
    main.removeCallbacks(tick);
    if (observer != null && observer.isAlive()) observer.removeOnWindowFocusChangeListener(focus);
    observer = null;
    activity = null;
    awaitingScreenOn = false;
    if (receiverRegistered) {
      receiverRegistered = false;
      context.unregisterReceiver(screen);
    }
  }

  private void onMain(Runnable work) {
    if (Looper.myLooper() == Looper.getMainLooper()) work.run();
    else main.post(work);
  }
}
