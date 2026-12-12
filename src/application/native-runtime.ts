import { ConnectionController, type ConnectionAdapter, type ConnectionAppState } from '../connection/controller';
import { DeviceFlow } from '../core/githubDevice';
import { GitHubRepositorySource, type RepositoryContentCache } from '../core/githubRepository';
import { GitHubError, GitHubTransport, type GitHubClock, type GitHubFetch } from '../core/githubTransport';
import { GitHubSession, type LogoutStatus, type RepositoryAccess, type SessionStorage } from '../core/session';
import type { ReadingPersistence } from '../integration/reading-persistence';
import { createRepositoryData } from '../integration/repository-data';
import type { DataProvider, ReadingStore } from '../ui/port';
import { readProgress } from '../ui/reading';

export type NativeState = 'disabled' | 'checking' | 'disconnected' | 'authorized' | 'empty' | 'locked' | 'failed';
type ApplicationSnapshot = Readonly<{ state: NativeState; data: DataProvider; store: ReadingStore; logoutStatus?: LogoutStatus; canLogout?: boolean }>;
export interface NativeApplication {
  readonly data: DataProvider;
  readonly store: ReadingStore;
  readonly controller?: ConnectionController;
  getSnapshot(): ApplicationSnapshot;
  subscribe(listener: () => void): () => void;
  attach(): () => void;
  retry(): Promise<void>;
  logout(): Promise<void>;
}

/** Supply only vetted ports. `lifecycle` must mean foreground AND device unlocked. */
export interface NativeApplicationPorts {
  readonly fetch: GitHubFetch;
  readonly clock: GitHubClock;
  readonly sessionStorage: SessionStorage;
  /** Private storage, covered by the session store's verified purge for full and scoped removal. */
  readonly readingStore: ReadingPersistence;
  /** Owned by the same verified purge boundary as the session and reading store. */
  readonly contentCache?: RepositoryContentCache;
  readonly lifecycle: ConnectionAppState;
  readonly openBrowser: ConnectionAdapter['openBrowser'];
}

const locked = () => ({ status: 'locked' } as const);
const idle = () => {};
const cleanupIdle = () => idle;
const skip = async () => {};
const defaults = () => readProgress(null);
const closedStore: ReadingStore = { load: defaults, savePosition: () => false, saveSize: idle };
const disabledData: DataProvider = { access: 'disabled', index: 'ready', repositories: [], categories: [], books: [], search: () => [],
  browse: locked, document: locked, chapter: locked, retry: idle };
const disabledSnapshot: ApplicationSnapshot = { state: 'disabled', data: disabledData, store: closedStore };
const lockedSnapshot: ApplicationSnapshot = { state: 'locked', data: { ...disabledData, access: 'locked' }, store: closedStore };
const disabled: NativeApplication = {
  data: disabledData, store: closedStore,
  getSnapshot: () => disabledSnapshot, subscribe: cleanupIdle, attach: cleanupIdle, retry: skip, logout: skip,
};

/** No platform fallbacks: the release entry point remains closed until all ports are supplied. */
export function createNativeApplication(ports?: NativeApplicationPorts): NativeApplication {
  if (!ports) return disabled;
  const { fetch, clock, sessionStorage, readingStore, contentCache, lifecycle, openBrowser } = ports;
  const transport = new GitHubTransport(fetch, clock);
  const session = new GitHubSession(transport, sessionStorage);
  const listeners = new Set<() => void>();

  let active = false;
  let attached = false;
  let operation = false;
  let lifecycleCheck = false;
  let failed = false;
  let revision = 0;
  let commandRevision = 0;
  let viewGeneration = 0;
  let restoreTask: Promise<void> | undefined;
  let leaseEnd: number | undefined;
  let stopTimer: (() => void) | undefined;
  let storePermit: RepositoryAccess | undefined;

  function state(): NativeState {
    if (!attached || !active || !lifecycle.isActive()) return 'locked';
    if (operation || lifecycleCheck) return 'checking';
    if (failed) return 'failed';
    const current = session.status;
    return current === 'uninitialized' ? 'checking' : current;
  }
  const ready = () => { const value = state(); return value === 'authorized' || value === 'empty'; };
  const canStart = () => state() === 'disconnected';
  const access = () => {
    const current = state();
    if (current === 'authorized' || current === 'empty') return 'ready';
    return current === 'disconnected' ? 'locked' : current;
  };
  const isLive = (permit: RepositoryAccess) => {
    try { permit.assert(); return true; }
    catch { return false; }
  };
  function accountGrant(): RepositoryAccess | undefined {
    if (state() !== 'authorized') return;
    const repo = session.list()[0];
    if (repo) {
      try { return session.access(repo.id); }
      catch { /* The lease changed during selection. */ }
    }
  }

  function publish() {
    const before = snapshot.state;
    const completedLogout = snapshot.logoutStatus !== 'complete' && session.logoutStatus === 'complete';
    const current = state();
    const grant = accountGrant();
    let store = closedStore;
    if (!grant) storePermit = undefined;
    else if (storePermit && isLive(storePermit)) store = snapshot.store;
    else {
      storePermit = grant;
      store = projection.readingStore(readingStore, () => storePermit === grant && state() === 'authorized' && isLive(grant));
    }
    const generation = viewGeneration;
    snapshot = { state: current, data: provider(() => generation === viewGeneration), store,
      logoutStatus: session.logoutStatus, canLogout: attached && active && !operation && !lifecycleCheck && session.canLogout };
    const nextEnd = ready() ? session.leaseExpiresAt : undefined;
    if (leaseEnd !== nextEnd) {
      stopTimer?.();
      leaseEnd = nextEnd;
      stopTimer = nextEnd === undefined ? undefined : clock.after(Math.max(0, nextEnd - clock.now()), () => {
        leaseEnd = undefined;
        stopTimer = undefined;
        reconcile();
      });
    }
    if (completedLogout) controller.resetAfterLogout();
    else if ((before === 'disconnected') !== (snapshot.state === 'disconnected')) controller.syncAvailability();
    for (const listener of listeners) listener();
  }

  function reconcile() {
    if (ready()) projection.sync();
    publish();
  }

  const projection = createRepositoryData({
    session: {
      get status() { return session.status; },
      list: () => session.list(), access: id => session.access(id),
      async recheck() {
        const epoch = revision;
        const command = commandRevision;
        try { await session.recheck(); }
        catch (error) { if (active && epoch === revision && command === commandRevision) failed = true; throw error; }
        finally { publish(); }
      },
    },
    source: new GitHubRepositorySource(session, contentCache),
    invalidate: publish,
  });

  async function transition(work: () => Promise<void>, closesViews = false) {
    if (!attached || !active || !lifecycle.isActive() || lifecycleCheck || operation) return;
    commandRevision++;
    operation = true;
    failed = false;
    try {
      if (closesViews) {
        viewGeneration++;
        const pending = work(); // Abort and latch before notifying subscribers of acceptance.
        publish();
        await pending;
      } else {
        publish();
        await work();
      }
    }
    catch (error) { failed = true; throw error; }
    finally { operation = false; reconcile(); }
  }

  async function lifecycleChanged(next: boolean) {
    const epoch = ++revision;
    if (!next) viewGeneration++;
    active = next;
    lifecycleCheck = next;
    // setForeground invalidates the old lease and aborts in-flight work synchronously.
    const foreground = session.setForeground(next);
    if (next && !restoreTask) {
      const task = session.startup().finally(() => { if (restoreTask === task) restoreTask = undefined; });
      restoreTask = task;
    }
    reconcile();
    try {
      await Promise.all([foreground, restoreTask]);
      if (epoch === revision && session.status === 'disconnected') failed = false;
    } catch { if (epoch === revision) failed = true; }
    finally {
      if (epoch === revision) {
        lifecycleCheck = false;
        if (session.status === 'authorized' || session.status === 'empty') failed = false;
        reconcile();
      }
    }
  }

  const controller = new ConnectionController({
    flow: new DeviceFlow(transport), clock, appState: lifecycle, openBrowser, canStart,
    session: {
      get status() { return session.status; },
      async connect(auth) {
        if (!canStart()) throw new GitHubError('locked');
        await transition(() => session.connect(auth));
      },
    },
  });

  async function retry() {
    try {
      const recoveringLogout = session.logoutStatus === 'incomplete';
      await transition(async () => {
        // Recover any pending purge/failed restore before verifying the inventory.
        try { await session.retryPurge(); }
        catch (error) {
          if (recoveringLogout || !(error instanceof GitHubError) || error.code !== 'locked') throw error;
          await session.recheck();
        }
      });
    } catch { /* The snapshot exposes a sanitized failure. */ }
  }


  function provider(current: () => boolean): DataProvider {
    const allowed = () => current() && ready();
    return {
      get access() { return current() ? access() : 'locked'; },
      get index() { return allowed() ? projection.index : 'ready'; },
      get repositories() { return allowed() ? projection.repositories : []; },
      get categories() { return allowed() ? projection.categories : []; },
      get books() { return allowed() ? projection.books : []; },
      search: (...args) => allowed() ? projection.search(...args) : [],
      browse: (...args) => allowed() ? projection.browse(...args) : locked(),
      document: id => allowed() ? projection.document(id) : locked(),
      chapter: (...args) => allowed() ? projection.chapter(...args) : locked(),
      retry() { if (allowed()) projection.retry(); else if (current()) void retry(); },
    };
  }
  const data = provider(() => true);
  let snapshot: ApplicationSnapshot = { state: 'locked', data, store: closedStore };
  return {
    controller, data,
    get store() { return snapshot.store; },
    attach() {
      if (attached) throw new Error('Native application already attached');
      attached = true;
      let mounted = true;
      const unsubscribe = lifecycle.subscribe(next => { if (mounted && active !== next) void lifecycleChanged(next); });
      const initial = lifecycle.isActive();
      if (initial !== active || !initial) void lifecycleChanged(initial);
      return () => {
        if (!mounted) return;
        mounted = false;
        unsubscribe();
        attached = false;
        void lifecycleChanged(false);
      };
    },
    getSnapshot: () => active && !lifecycle.isActive() ? lockedSnapshot : snapshot,
    subscribe(listener) { listeners.add(listener); return () => { listeners.delete(listener); }; },
    retry,
    async logout() {
      if (!session.canLogout) return;
      try { await transition(() => session.logout(), true); }
      catch { /* Keep access closed while the session retains its purge marker. */ }
    },
  };
}
