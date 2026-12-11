import type { ConnectionAppState } from '../connection/controller';
import { storageFailure } from './sessionStorageCodec';

const event = 'onPrivateLifecycleChanged';
export interface AndroidLifecycleModule {
  // Positive native epoch only while foreground, focused and unlocked; zero otherwise.
  lifecycleStamp(): unknown;
  addListener(name: typeof event, listener: (payload: unknown) => void): { remove(): void };
}

export function bindAndroidLifecycle(bridge: AndroidLifecycleModule): ConnectionAppState {
  if (typeof bridge.lifecycleStamp !== 'function' || typeof bridge.addListener !== 'function') return storageFailure();
  const sample = () => {
    try {
      const value = bridge.lifecycleStamp();
      if (typeof value === 'number' && Number.isSafeInteger(value) && value > 0) return value;
    } catch { /* Missing bridge state is never foreground. */ }
    return 0;
  };
  const listeners = new Set<(active: boolean) => void>();
  let subscription: ReturnType<AndroidLifecycleModule['addListener']> | undefined;
  let observed = 0;
  function update() {
    const next = sample(); // Events are wakeups, never authorization payloads.
    if (next === observed) return;
    const wasActive = observed !== 0;
    observed = 0;
    if (wasActive) for (const listener of listeners) listener(false);
    // Do not reopen on a stale positive sample after a closure callback.
    if (listeners.size && next !== 0 && sample() === next) {
      observed = next;
      for (const listener of listeners) listener(true);
    }
  }
  return {
    isActive: () => observed !== 0 && observed === sample(),
    subscribe(listener) {
      if (!subscription) {
        try {
          subscription = bridge.addListener(event, update);
          if (typeof subscription?.remove !== 'function') return () => {};
        } catch { return () => {}; }
      }
      listeners.add(listener);
      if (observed !== 0 && observed === sample()) listener(true);
      else update();
      return () => {
        listeners.delete(listener);
        if (listeners.size === 0) {
          observed = 0;
          try { subscription?.remove(); }
          catch { /* The renderer may have destroyed the emitter first. */ }
          finally { subscription = undefined; }
        }
      };
    },
  };
}
