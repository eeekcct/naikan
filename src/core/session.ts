import {parseTokenPair, validClientId, validPair, type DeviceAuthorization, type TokenPair} from './githubDevice';
import {readEligibleInventory, repositoryPath, sameRepository, type GitHubRepository} from './githubInventory';
import {GitHubError, GitHubTransport, validId, type GitHubGetOptions, type GitHubPayload} from './githubTransport';

export type SessionRecord = Readonly<{clientId: string; accountId: number; generation: number; repositoryIds: readonly number[]}> & (
  | {readonly phase: 'ready'; readonly pair: TokenPair}
  | {readonly phase: 'refreshing'}
  | {readonly phase: 'purging'; readonly marker: PurgeMarker}
);
export interface PurgeMarker { readonly accountId: number; readonly repositoryId?: number }
export interface SessionStorage {
  readSession(): Promise<SessionRecord | null>;
  /** One atomic durable replacement; never store individual tokens separately. */
  writeSession(record: SessionRecord): Promise<void>;
  readPurge(): Promise<PurgeMarker | null>;
  writePurge(marker: PurgeMarker): Promise<void>;
  clearPurge(): Promise<void>;
  /** A process-owned admission barrier, with no disk I/O. */
  closeForLogout?(marker: PurgeMarker): void;
  /** Explicit recovery only: native-owned exact scope, never a caller guess. */
  readPurgeRecovery?(): Promise<PurgeMarker | null>;
  /** Explicit same-owner retry only; true means the exact interrupted intent is durable again. */
  rearmInterruptedClear?(marker: PurgeMarker): Promise<boolean>;
  /** Idempotent. Full purge also removes credentials; partial purge never does. */
  purgeData(marker: PurgeMarker): Promise<void>;
  verifyPurged(marker: PurgeMarker): Promise<boolean>;
}
export interface RepositoryAccess {
  readonly accountId: number;
  readonly repository: GitHubRepository;
  readonly sessionGeneration: number;
  readonly tokenGeneration: number;
  readonly expiresAt?: number;
  readonly signal: AbortSignal;
  /** Call immediately before every read/write, publication and display, not just before awaits. */
  assert(): void;
}
export type SessionStatus = 'uninitialized' | 'disconnected' | 'locked' | 'checking' | 'authorized' | 'empty';
export type LogoutStatus = 'pending' | 'incomplete' | 'complete';
const LEASE = 300_000;
const asError = (error: unknown) => error instanceof GitHubError ? error : new GitHubError('storage');
const isPermissionFailure = (error: GitHubError) => error.code === 'http' && (error.status === 403 || error.status === 404);
const requireAccess = (): never => { throw new GitHubError('locked'); };
const validMarker = (marker: PurgeMarker) => validId(marker.accountId) && (marker.repositoryId === undefined || validId(marker.repositoryId));
function validRecord(value: SessionRecord): boolean {
  return validClientId(value.clientId) && validId(value.accountId) && validId(value.generation) && Array.isArray(value.repositoryIds) && value.repositoryIds.every(validId) &&
    (value.phase === 'refreshing' || value.phase === 'ready' && validPair(value.pair) || value.phase === 'purging' && validMarker(value.marker) && value.marker.accountId === value.accountId);
}
interface Live { record: SessionRecord; accessEnds: number; refreshEnds: number }
interface Lease { until: number; repositories: ReadonlyMap<number, GitHubRepository>; wallUntil: number }

type RepositoryOptions = Omit<GitHubGetOptions, 'guard'>;
export class GitHubSession {
  private initialized = false;
  private blocked = false;
  private foreground = true;
  private sessionEpoch = 0;
  private verificationEpoch = 0;
  private lifetime = new AbortController();
  private accessLife = new AbortController();
  private live?: Live;
  private lease?: Lease;
  private hidden = new Map<number, AbortController>();
  private pendingMarker?: PurgeMarker;
  private failureMarkerNeedsWrite = false;
  private checking?: {epoch: number; promise: Promise<void>};
  private refreshing?: {session: number; generation: number; promise: Promise<void>};
  private storageQueue: Promise<unknown> = Promise.resolve();
  private startupTask?: Promise<void>;
  private transition = false;
  private logoutState?: LogoutStatus;
  private wallHigh = -Infinity;
  private wallSample = {wall: -Infinity, now: -Infinity};
  constructor(readonly transport: GitHubTransport, private readonly store: SessionStorage) {}

  get status(): SessionStatus {
    if (!this.initialized) return this.blocked ? 'locked' : 'uninitialized';
    if (this.blocked) return 'locked';
    if (this.transition) return 'checking';
    if (!this.live) return 'disconnected';
    if (!this.currentLease()) return this.checking ? 'checking' : 'locked';
    return this.list().length ? 'authorized' : 'empty';
  }
  get leaseExpiresAt(): number | undefined { return this.currentLease()?.until; }
  get logoutStatus(): LogoutStatus | undefined { return this.logoutState; }
  get canLogout(): boolean { return this.initialized && !!this.live && !this.transition && this.logoutState !== 'incomplete'; }
  list(): readonly GitHubRepository[] { return [...(this.currentLease()?.repositories.values() ?? [])].filter(r => !this.hidden.has(r.id)); }

  startup(): Promise<void> {
    return this.startRestore(false);
  }

  private startRestore(explicitRetry: boolean): Promise<void> {
    if (this.initialized) return Promise.resolve();
    return this.startupTask ??= this.restore(explicitRetry).finally(() => { this.startupTask = undefined; });
  }
  private async restore(explicitRetry: boolean) {
    try {
      await this.serial(async () => {
        if (this.logoutState === 'incomplete' && !explicitRetry) throw new GitHubError('storage');
        if (this.pendingMarker && this.store.rearmInterruptedClear) {
          // This native owner already knows restoration hit a purge failure. Lifecycle
          // notifications cannot retry it or reinterpret a missing journal as success.
          if (!explicitRetry) throw new GitHubError('storage');
          const logout = this.pendingMarker.repositoryId === undefined;
          await this.resumePurge(true);
          if (logout) this.logoutState = 'complete';
        } else {
          let pending: PurgeMarker | null = null;
          try { pending = await this.store.readPurge(); }
          catch (error) {
            if (error instanceof GitHubError && error.code === 'locked') throw error;
            if (this.store.readPurgeRecovery) this.logoutState = 'incomplete';
            if (!explicitRetry || !this.store.readPurgeRecovery) throw error;
            const recovery = await this.store.readPurgeRecovery();
            if (!recovery || !validMarker(recovery)) throw error;
            this.pendingMarker = recovery;
            this.failureMarkerNeedsWrite = true;
            await this.resumePurge(true);
            this.logoutState = recovery.repositoryId === undefined ? 'complete' : undefined;
          }
          if (pending) {
            if (pending.repositoryId === undefined) this.logoutState = 'pending';
            await this.finishPurge(pending);
            this.logoutState = pending.repositoryId === undefined ? 'complete' : undefined;
          }
          // A successful exploratory read after a failure is not proof of a completed purge.
          if (this.logoutState === 'incomplete') throw new GitHubError('storage');
        }
        const stored = await this.store.readSession();
        if (stored && !validRecord(stored)) throw new GitHubError('storage');
        if (stored?.phase === 'purging') await this.purge(stored.marker, stored);
        else if (stored) this.install(stored);
        this.blocked = this.live?.record.phase === 'refreshing';
        this.initialized = true;
      });
    } catch {
      this.blocked = true;
      if (this.logoutState === 'pending') this.logoutState = 'incomplete';
      throw new GitHubError('storage');
    }
    if (this.live && !this.blocked && this.foreground) await this.recheck();
  }

  async connect(auth: DeviceAuthorization) {
    if (!validClientId(auth.clientId) || !validPair(auth.pair)) throw new GitHubError('invalid');
    if (!this.initialized || this.pendingMarker || this.transition || !this.foreground) return requireAccess();
    this.logoutState = undefined;
    this.transition = true;
    this.advanceSession();
    const epoch = this.sessionEpoch;
    let recheckAfterSave = false;
    try {
      const previous = this.live?.record;
      if (previous) await this.serial(() => this.purge({accountId: previous.accountId}, previous));
      this.live = undefined;
      this.blocked = false;
      this.assertEpoch(epoch);
      if (!this.foreground) return requireAccess();
      const signal = this.lifetime.signal;
      const start = this.transport.clock.now();
      const lifetime = this.toElapsed(auth.pair);
      const deadline = Math.min(start + LEASE, lifetime.accessEnds, lifetime.refreshEnds);
      const inventory = await readEligibleInventory(this.transport, auth.pair.accessToken, {deadline, signal});
      this.assertEpoch(epoch);
      if (this.wall() >= Math.min(auth.pair.accessExpiresAt, auth.pair.refreshExpiresAt) || this.transport.clock.now() >= deadline) return requireAccess();
      const ready: SessionRecord = {phase: 'ready', clientId: auth.clientId, accountId: inventory.accountId, generation: 1, pair: Object.freeze({...auth.pair}), repositoryIds: [...inventory.repositories.keys()]};
      try { await this.serial(() => this.store.writeSession(ready)); }
      catch { this.blocked = true; this.install(ready); this.pendingMarker = {accountId: ready.accountId}; this.failureMarkerNeedsWrite = true; throw new GitHubError('storage'); }
      this.assertEpoch(epoch);
      this.live = {record: ready, ...lifetime};
      const wallUntil = Math.min(ready.pair.accessExpiresAt, ready.pair.refreshExpiresAt);
      if (this.foreground && !signal.aborted && this.transport.clock.now() < deadline && this.wall() < wallUntil) {
        this.lease = {until: deadline, repositories: inventory.repositories, wallUntil};
      } else recheckAfterSave = this.foreground;
    } catch (error) { throw asError(error); }
    finally { this.transition = false; }
    if (recheckAfterSave) await this.recheck();
  }

  async setForeground(active: boolean) {
    if (this.foreground === active) return;
    this.foreground = active;
    this.verificationEpoch++;
    this.closeLease();
    this.lifetime.abort();
    this.lifetime = new AbortController();
    if (active && this.initialized && this.live && !this.blocked && !this.transition) await this.recheck();
  }

  async logout() {
    if (!this.canLogout) return requireAccess();
    const record = this.live?.record;
    if (!record) return requireAccess();
    const marker = {accountId: record.accountId};
    this.transition = true;
    this.blocked = true;
    this.logoutState = 'pending';
    try {
      this.failureMarkerNeedsWrite = true;
      try { this.store.closeForLogout?.(marker); }
      finally { this.advanceSession(); }
      await this.serial(async () => {
        await this.purge(marker, record, true);
        this.live = undefined;
        this.blocked = false;
      });
      this.logoutState = 'complete';
    } catch {
      this.pendingMarker = marker;
      this.logoutState = 'incomplete';
      throw new GitHubError('storage');
    }
    finally { this.transition = false; }
  }

  /** Retry a storage failure without allowing an account change or reopening the old lease. */
  async retryPurge() {
    if (!this.initialized) return this.startRestore(true);
    if (!this.pendingMarker || this.transition) return requireAccess();
    const marker = this.pendingMarker;
    const logout = this.logoutState === 'incomplete';
    this.transition = true;
    if (logout) this.logoutState = 'pending';
    try {
      await this.serial(() => this.resumePurge(true));
      if (marker.repositoryId === undefined) this.live = undefined;
      this.blocked = this.live?.record.phase === 'refreshing';
      if (logout) this.logoutState = 'complete';
    } catch {
      if (logout) this.logoutState = 'incomplete';
      throw new GitHubError('storage');
    }
    finally { this.transition = false; }
    if (this.live && !this.blocked && this.foreground) await this.recheck();
  }

  recheck(): Promise<void> {
    const epoch = this.verificationEpoch;
    if (this.checking?.epoch === epoch) return this.checking.promise;
    const promise = this.verify(epoch).finally(() => { if (this.checking?.promise === promise) this.checking = undefined; });
    this.checking = {epoch, promise};
    return promise;
  }

  access(repositoryId: number): RepositoryAccess {
    const lease = this.currentLease();
    const repository = lease?.repositories.get(repositoryId);
    const record = this.live?.record;
    if (!lease || !repository || !record || this.hidden.has(repositoryId)) throw new GitHubError(lease ? 'denied' : 'locked');
    const sessionGeneration = this.sessionEpoch;
    const signal = this.accessLife.signal;
    const assert = () => {
      const active = this.currentLease()?.repositories.get(repositoryId);
      if (!active || signal.aborted || this.hidden.has(repositoryId) || this.sessionEpoch !== sessionGeneration || this.live?.record.generation !== record.generation || !sameRepository(repository, active)) return requireAccess();
    };
    const session = this;
    return Object.freeze({accountId: record.accountId, repository, sessionGeneration, tokenGeneration: record.generation,
      get expiresAt() { assert(); return session.currentLease()?.until; }, signal, assert});
  }

  /** Fixed REST route scoped to the current numeric ID. Never passes tokens to callers. */
  async repositoryGet(repositoryId: number, path: string, options: RepositoryOptions = {}): Promise<GitHubPayload> {
    const access = this.access(repositoryId);
    const prefix = repositoryPath(access.repository);
    if (path !== prefix && !path.startsWith(`${prefix}/`)) throw new GitHubError('denied');
    const original = this.live!.record;
    if (original.phase !== 'ready') return requireAccess();
    const run = async (permit: RepositoryAccess, token: string, retry = options.retry) => {
      const signals = [permit.signal, ...(options.signal ? [options.signal] : [])];
      const controller = new AbortController();
      const abort = () => controller.abort();
      for (const signal of signals) { if (signal.aborted) abort(); else signal.addEventListener('abort', abort, {once: true}); }
      try {
        permit.assert();
        const deadline = Math.min(options.deadline ?? Infinity, this.currentLease()!.until);
        const response = await this.transport.get(path, token, {...options, retry, signal: controller.signal, deadline, guard: permit.assert});
        permit.assert();
        return response;
      } finally { for (const signal of signals) signal.removeEventListener('abort', abort); }
    };
    try { return await run(access, original.pair.accessToken); }
    catch (error) {
      const failure = asError(error);
      if (failure.status === 401 && failure.code === 'http') {
        const refreshedGeneration = original.generation + 1;
        try {
          if (!this.foreground || access.sessionGeneration !== this.sessionEpoch) return requireAccess();
          await this.rotate(original.generation);
          if (!this.currentLease()) await this.recheck();
          const updated = this.access(repositoryId);
          const ready = this.live!.record;
          if (ready.phase !== 'ready' || updated.sessionGeneration !== access.sessionGeneration || ready.generation !== refreshedGeneration || !sameRepository(access.repository, updated.repository)) throw new GitHubError('identity');
          return await run(updated, ready.pair.accessToken, false);
        } catch (retryFailure) {
          const e = asError(retryFailure);
          // A cooldown or unreadable 403 is not evidence that repository access changed.
          if (e.code === 'rate-limit' || (e.status === 403 && (e.code === 'invalid-response' || e.code === 'timeout'))) throw e;
          const permissionFailure = isPermissionFailure(e);
          if (this.sessionEpoch === access.sessionGeneration && this.foreground) {
            if (permissionFailure || e.code === 'identity' || e.code === 'redirect') await this.invalidateRepository(repositoryId).catch(() => {});
            else if (e.code !== 'cancelled' && e.code !== 'denied') this.lock();
          }
          throw permissionFailure ? new GitHubError('denied', e.status) : e;
        }
      }
      if (this.sessionEpoch === access.sessionGeneration && (failure.code === 'redirect' || isPermissionFailure(failure))) {
        await this.invalidateRepository(repositoryId);
        throw new GitHubError('denied');
      }
      throw failure;
    }
  }

  /** Serialize guarded private writes with purge, so logout cannot be overtaken by a late save. */
  async commitRepositoryData<T>(permit: RepositoryAccess, operation: () => Promise<T>): Promise<T> {
    permit.assert();
    return this.serial(async () => {
      permit.assert();
      const result = await operation();
      permit.assert();
      return result;
    });
  }

  /** Identity mismatch, rename, or removal: synchronously hide, then confirm via inventory only. */
  async invalidateRepository(id: number) {
    if (!this.hidden.has(id)) this.hidden.set(id, new AbortController());
    this.accessLife.abort();
    this.accessLife = new AbortController();
    this.verificationEpoch++;
    await this.recheck();
  }

  private async verify(epoch: number): Promise<void> {
    const session = this.sessionEpoch;
    const signal = this.lifetime.signal;
    this.assertVerification(session, epoch, signal);
    let live = this.live;
    if (!live) return;
    if (live.record.phase !== 'ready' || !this.refreshUsable(live)) { this.lock(); return requireAccess(); }
    if (!this.accessUsable(live)) { await this.rotate(live.record.generation); live = this.live!; }
    let forInventory = live;
    const start = this.transport.clock.now();
    const run = (current: Live) => {
      const {record} = current;
      if (record.phase !== 'ready') return requireAccess();
      const deadline = Math.min(start + LEASE, current.accessEnds, current.refreshEnds);
      return readEligibleInventory(this.transport, record.pair.accessToken, {deadline, signal, guard: () => this.assertVerification(session, epoch, signal)});
    };
    let inventory;
    try { inventory = await run(forInventory); }
    catch (error) {
      if (!(error instanceof GitHubError) || error.code !== 'http' || error.status !== 401) throw error;
      await this.rotate(forInventory.record.generation);
      forInventory = this.live!;
      try { inventory = await run(forInventory); }
      catch (retryError) { if (retryError instanceof GitHubError && retryError.status === 401) this.lock(); throw retryError; }
    }
    this.assertVerification(session, epoch, signal);
    const record = forInventory.record;
    if (record.phase !== 'ready' || this.live?.record !== record) return requireAccess();
    if (inventory.accountId !== record.accountId) { this.lock(); throw new GitHubError('identity'); }
    const deadline = Math.min(start + LEASE, forInventory.accessEnds, forInventory.refreshEnds);
    const wallUntil = Math.min(record.pair.accessExpiresAt, record.pair.refreshExpiresAt);
    if (this.transport.clock.now() >= deadline || this.wall() >= wallUntil) return requireAccess();
    const removed = record.repositoryIds.filter(id => !inventory.repositories.has(id));
    for (const id of removed) this.hidden.set(id, new AbortController());
    // A revoked cache worker must be interrupted before waiting for the storage queue it occupies.
    if (removed.length) this.closeLease();
    const updated: SessionRecord = {...record, repositoryIds: [...inventory.repositories.keys()]};
    if (removed.length || updated.repositoryIds.length !== record.repositoryIds.length || updated.repositoryIds.some(id => !record.repositoryIds.includes(id))) {
      try {
        await this.serial(async () => {
          this.assertVerification(session, epoch, signal);
          for (const id of removed) await this.purge({accountId: record.accountId, repositoryId: id}, record);
          this.assertVerification(session, epoch, signal);
          await this.store.writeSession(updated);
        });
      } catch (error) { if (asError(error).code !== 'locked') this.lock(); throw asError(error); }
      if (this.sessionEpoch === session && this.live?.record === record) this.live = {...forInventory, record: updated};
    }
    this.assertVerification(session, epoch, signal);
    if (this.live?.record.generation !== record.generation || this.transport.clock.now() >= deadline || this.wall() >= wallUntil) return requireAccess();
    // Mapping changes invalidate existing view/storage guards even for the same numeric ID.
    if (this.lease && [...this.lease.repositories].some(([id, old]) => { const now = inventory.repositories.get(id); return !now || !sameRepository(old, now); })) this.closeLease();
    this.hidden.clear();
    this.lease = {until: deadline, wallUntil, repositories: inventory.repositories};
  }

  private rotate(generation: number): Promise<void> {
    const session = this.sessionEpoch;
    const existing = this.refreshing;
    if (existing?.session === session && existing.generation === generation) return existing.promise;
    if (this.live?.record.generation !== generation) return this.live?.record.phase === 'ready' && this.live.record.generation === generation + 1 ? Promise.resolve() : Promise.reject(new GitHubError('locked'));
    // Invalidates old work synchronously; matching late 401s reuse the retained result.
    this.closeLease();
    const promise = this.refresh(session, generation);
    this.refreshing = {session, generation, promise};
    return promise;
  }

  private async refresh(session: number, generation: number) {
    const live = this.live;
    const record = live?.record;
    if (!live || record?.phase !== 'ready' || this.blocked || !this.foreground || !this.refreshUsable(live)) { this.lock(); return requireAccess(); }
    this.transport.assertReady();
    const signal = this.lifetime.signal;
    const started = {wall: this.wall(), elapsed: this.transport.clock.now()};
    const {pair, ...meta} = record;
    const pending: SessionRecord = {...meta, phase: 'refreshing'};
    try {
      await this.serial(async () => {
        this.assertEpoch(session);
        if (signal.aborted || !this.foreground) return requireAccess();
        await this.store.writeSession(pending);
      });
      this.assertEpoch(session);
      this.live = {...live, record: pending};
      if (signal.aborted || !this.foreground) return requireAccess();
      const next = parseTokenPair(await this.transport.oauth('token', {client_id: record.clientId, refresh_token: pair.refreshToken, grant_type: 'refresh_token'}, {deadline: live.refreshEnds, signal}), this.transport.clock, started);
      if (next.refreshToken === pair.refreshToken || next.accessToken === pair.accessToken) return requireAccess();
      const ready: SessionRecord = {...meta, phase: 'ready', generation: generation + 1, pair: next};
      await this.serial(async () => {
        this.assertEpoch(session);
        if (signal.aborted || !this.foreground) return requireAccess();
        await this.store.writeSession(ready);
        this.assertEpoch(session);
        this.install(ready);
      });
      if (signal.aborted || !this.foreground) return requireAccess();
    } catch {
      if (session === this.sessionEpoch) this.lock();
      return requireAccess();
    }
  }

  private async purge(marker: PurgeMarker, record: SessionRecord, logout = false) {
    this.pendingMarker = marker;
    this.failureMarkerNeedsWrite = true;
    try { await this.store.writePurge(marker); this.failureMarkerNeedsWrite = false; }
    catch {
      // Explicit logout never replaces a credential before journal acknowledgement.
      // Keep the existing repository-exclusion fallback separate.
      if (logout || this.logoutState === 'pending') throw new GitHubError('storage');
      // If the journal path fails, replace the credential record with a durable lock/tombstone.
      // A partial purge fallback destroys credentials, so recover through a full account purge.
      const fallback = {accountId: marker.accountId};
      try {
        await this.store.writeSession({phase: 'purging', accountId: record.accountId, clientId: record.clientId, generation: record.generation, repositoryIds: record.repositoryIds, marker: fallback});
        this.pendingMarker = fallback;
      } catch { /* neither store write could be confirmed; stay locked and surface failure */ }
      this.lock();
      throw new GitHubError('storage');
    }
    await this.finishPurge(marker);
  }
  private async resumePurge(explicitRetry = false) {
    const marker = this.pendingMarker!;
    if (explicitRetry && await this.store.rearmInterruptedClear?.(marker) === true) {
      await this.finishPurge(marker);
      return;
    }
    // Clear can unlink the journal and then fail its durability acknowledgement.
    // Re-arm a missing intent before redoing deletion and verification. A failed
    // journal read is not absence and must leave the session closed.
    if (this.failureMarkerNeedsWrite) await this.store.writePurge(marker);
    else {
      let durable: PurgeMarker | null = null;
      try { durable = await this.store.readPurge(); }
      catch (error) {
        const recovery = explicitRetry ? await this.store.readPurgeRecovery?.() : undefined;
        if (!recovery || recovery.accountId !== marker.accountId || recovery.repositoryId !== marker.repositoryId) throw error;
      }
      if (durable == null) await this.store.writePurge(marker);
      else if (durable.accountId !== marker.accountId || durable.repositoryId !== marker.repositoryId) throw new GitHubError('storage');
    }
    await this.finishPurge(marker);
  }
  private async finishPurge(marker: PurgeMarker) {
    if (!validMarker(marker)) throw new GitHubError('storage');
    this.pendingMarker = marker;
    this.failureMarkerNeedsWrite = false;
    await this.store.purgeData(marker);
    if (!(await this.store.verifyPurged(marker))) throw new GitHubError('storage');
    await this.store.clearPurge();
    this.pendingMarker = undefined;
    if (marker.repositoryId === undefined && this.live?.record.accountId === marker.accountId) this.live = undefined;
  }

  private serial<T>(operation: () => Promise<T>): Promise<T> {
    const queued = this.storageQueue.then(operation);
    this.storageQueue = queued.catch(() => {});
    return queued;
  }
  private toElapsed(pair: TokenPair): Omit<Live, 'record'> {
    const wall = this.wall();
    const now = this.transport.clock.now();
    if (wall < pair.issuedAt) return {accessEnds: now, refreshEnds: now};
    return {accessEnds: now + pair.accessExpiresAt - wall, refreshEnds: now + pair.refreshExpiresAt - wall};
  }
  private install(record: SessionRecord) {
    this.live = {record, ...(record.phase === 'ready' ? this.toElapsed(record.pair) : {accessEnds: 0, refreshEnds: 0})};
  }
  private wall() {
    const now = this.transport.clock.now();
    const wall = this.transport.clock.wallNow();
    // High-water elapsed projection survives wall rollback while this process is alive.
    this.wallHigh = Math.max(wall, this.wallHigh + Math.max(0, now - this.wallSample.now));
    if (this.wallSample.now === -Infinity) this.wallHigh = wall;
    this.wallSample = {wall, now};
    return this.wallHigh;
  }
  private refreshUsable(live: Live) { return live.record.phase === 'ready' && this.transport.clock.now() < live.refreshEnds && this.wall() < live.record.pair.refreshExpiresAt; }
  private accessUsable(live: Live) { return live.record.phase === 'ready' && this.transport.clock.now() < live.accessEnds && this.wall() < live.record.pair.accessExpiresAt; }
  private currentLease() {
    if (!this.foreground || this.blocked || this.transition || !this.lease) return;
    if (this.transport.clock.now() >= this.lease.until || this.wall() >= this.lease.wallUntil) { this.closeLease(); return; }
    return this.lease;
  }
  private assertEpoch(epoch: number) { if (epoch !== this.sessionEpoch) return requireAccess(); }
  private assertVerification(session: number, verification: number, signal: AbortSignal) {
    if (this.blocked || this.transition || !this.foreground || signal.aborted || verification !== this.verificationEpoch) return requireAccess();
    this.assertEpoch(session);
  }
  private closeLease() { this.lease = undefined; this.accessLife.abort(); this.accessLife = new AbortController(); }
  private lock() { this.blocked = true; this.verificationEpoch++; this.lifetime.abort(); this.lifetime = new AbortController(); this.closeLease(); }
  private advanceSession() { this.sessionEpoch++; this.verificationEpoch++; this.lifetime.abort(); this.lifetime = new AbortController(); this.closeLease(); this.hidden.clear(); this.refreshing = undefined; }
}
