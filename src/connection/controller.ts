import { DEVICE_VERIFICATION_URL, validClientId, type DeviceFlow } from '../core/githubDevice';
import type { GitHubClock } from '../core/githubTransport';
import type { GitHubSession } from '../core/session';

export interface ConnectionAppState {
  isActive(): boolean;
  subscribe(listener: (active: boolean) => void): () => void;
}

export interface ConnectionAdapter {
  /** This flow belongs exclusively to the controller. */
  flow: Pick<DeviceFlow, 'state' | 'start' | 'poll' | 'cancel' | 'setForeground'>;
  /** The app owns startup and ongoing foreground/reverification for the shared session. */
  session: Pick<GitHubSession, 'connect' | 'status'>;
  /** Use the same elapsed clock as DeviceFlow (including time spent asleep). */
  clock: Pick<GitHubClock, 'now' | 'after'>;
  appState: ConnectionAppState;
  canStart?(): boolean;
  openBrowser(url: typeof DEVICE_VERIFICATION_URL): Promise<unknown>;
}

type Phase =
  | { readonly kind: 'idle' | 'unconfigured' | 'invalid-client-id' | 'starting' | 'checking' | 'authorized' | 'empty' | 'locked' | 'cancelled' | 'denied' | 'expired' | 'paused' }
  | { readonly kind: 'failed'; readonly stage: 'device' | 'session' }
  | { readonly kind: 'waiting'; readonly userCode: string; readonly remainingSeconds: number; readonly browser: 'ready' | 'opening' | 'failed' };
export type ConnectionState = Phase & { readonly canStart: boolean };

// Reject common lookalikes before they can reach even the device-code endpoint.
function isPublicClientId(value: string) {
  return validClientId(value) && !/^(?:\d+$|[a-f0-9]{40}$|gh[pousr]_|github_pat_)/i.test(value);
}

export class ConnectionController {
  private snapshot: ConnectionState = { kind: 'idle', canStart: false };
  private listeners = new Set<() => void>();
  private attachment?: object;
  private foreground = false;
  private foregroundEpoch = 0;
  private attempt = 0;
  private busy = false;
  private browser: 'ready' | 'opening' | 'failed' = 'ready';
  private stopTimer?: () => void;
  private result?: Phase;

  constructor(private readonly adapter: ConnectionAdapter) {}

  getSnapshot = () => this.snapshot;
  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => { this.listeners.delete(listener); };
  };

  /** The application calls this when the shared session's start gate changes. */
  syncAvailability = () => this.refresh();

  /** Called only after the session confirms that the scoped local logout completed. */
  resetAfterLogout = () => {
    this.attempt++;
    this.adapter.flow.cancel();
    this.browser = 'ready';
    this.result = { kind: 'idle' };
    this.refresh();
  };

  /** Attach to one visible presentation; cleanup cancels any unfinished device challenge. */
  attach = () => {
    if (this.attachment) throw new Error('ConnectionController already attached');
    const attachment = this.attachment = {};
    const onChange = (active: boolean) => {
      if (this.attachment !== attachment) return;
      if (this.foreground !== active) this.foregroundEpoch++;
      this.foreground = active;
      this.adapter.flow.setForeground(active);
      this.refresh();
    };
    const unsubscribe = this.adapter.appState.subscribe(onChange);
    onChange(this.adapter.appState.isActive());
    return () => {
      if (this.attachment !== attachment) return;
      this.attachment = undefined;
      unsubscribe();
      this.foreground = false;
      this.foregroundEpoch++;
      this.attempt++;
      this.adapter.flow.setForeground(false);
      this.adapter.flow.cancel();
      this.result = { kind: 'idle' };
      this.refresh();
    };
  };

  start = async (clientId: string) => {
    this.refresh();
    if (!this.snapshot.canStart) return;
    if (!clientId) { this.result = { kind: 'unconfigured' }; this.refresh(); return; }
    if (!isPublicClientId(clientId)) { this.result = { kind: 'invalid-client-id' }; this.refresh(); return; }
    const attempt = ++this.attempt;
    this.browser = 'ready';
    this.result = { kind: 'starting' };
    this.busy = true;
    this.refresh();
    try {
      await this.adapter.flow.start(clientId);
      if (this.attempt === attempt) this.result = undefined;
    } catch {
      if (this.attempt === attempt) this.result = { kind: 'failed', stage: 'device' };
    } finally {
      this.busy = false;
      this.refresh();
    }
  };

  cancel = () => {
    if (!this.attachment || !['waiting', 'paused', 'starting'].includes(this.snapshot.kind)) return;
    this.attempt++;
    this.adapter.flow.cancel();
    this.result = { kind: 'cancelled' };
    this.refresh();
  };

  openVerification = async () => {
    this.refresh();
    if (!this.foreground || this.snapshot.kind !== 'waiting' || this.browser === 'opening') return;
    const attempt = this.attempt;
    this.browser = 'opening';
    this.refresh();
    try {
      await this.adapter.openBrowser(DEVICE_VERIFICATION_URL);
      if (this.attempt === attempt) this.browser = 'ready';
    } catch {
      if (this.attempt === attempt) this.browser = 'failed';
    } finally { this.refresh(); }
  };

  private refresh() {
    this.stopTimer?.();
    this.stopTimer = undefined;
    const state = this.adapter.flow.state;
    if (this.result?.kind === 'starting' && state.kind === 'cancelled') this.result = undefined;
    let phase: Phase;
    if (!this.attachment) phase = { kind: 'idle' };
    else if (this.result) phase = this.result;
    else if (state.kind === 'waiting') {
      const now = this.adapter.clock.now();
      if (now >= state.expiresAt) {
        this.adapter.flow.cancel();
        phase = this.result = { kind: 'expired' };
      } else if (this.foreground) {
        const remainingSeconds = Math.ceil((state.expiresAt - now) / 1000);
        phase = { kind: 'waiting', userCode: state.userCode, remainingSeconds, browser: this.browser };
        const nextTick = state.expiresAt - (remainingSeconds - 1) * 1000;
        const delay = Math.max(0, Math.min(this.busy ? Infinity : state.nextPollAt, nextTick) - now);
        this.stopTimer = this.adapter.clock.after(delay, () => this.tick());
      } else phase = { kind: 'paused' };
    } else if (state.kind === 'failed' || state.kind === 'authorized') phase = { kind: 'failed', stage: 'device' };
    else phase = { kind: state.kind };
    const canStart = this.foreground && !this.busy && this.adapter.canStart?.() !== false && !['starting', 'waiting', 'checking', 'authorized', 'empty'].includes(phase.kind);
    this.snapshot = { ...phase, canStart };
    for (const listener of this.listeners) listener();
  }

  private tick() {
    const state = this.adapter.flow.state;
    const now = this.adapter.clock.now();
    if (this.foreground && !this.busy && !this.result && state.kind === 'waiting' && now >= state.nextPollAt && now < state.expiresAt) {
      void this.poll(state.expiresAt);
    } else this.refresh();
  }

  private async poll(expiresAt: number) {
    const attempt = this.attempt;
    const foregroundEpoch = this.foregroundEpoch;
    this.busy = true;
    let stage: 'device' | 'session' = 'device';
    try {
      const pending = this.adapter.flow.poll();
      this.refresh();
      const auth = await pending;
      if (!auth || this.attempt !== attempt) return;
      if (this.adapter.clock.now() >= expiresAt) { this.result = { kind: 'expired' }; return; }
      if (this.foregroundEpoch !== foregroundEpoch) { this.result = { kind: 'cancelled' }; return; }
      stage = 'session';
      // GitHubSession owns the inventory and durable commit. Do not offer device cancellation after handoff.
      this.result = { kind: 'checking' };
      this.refresh();
      await this.adapter.session.connect(auth);
      if (this.attempt !== attempt) return;
      const status = this.adapter.session.status;
      this.result = { kind: status === 'authorized' || status === 'empty' ? status : 'locked' };
    } catch {
      if (this.attempt === attempt) this.result = { kind: 'failed', stage };
    } finally {
      this.busy = false;
      this.refresh();
    }
  }
}
