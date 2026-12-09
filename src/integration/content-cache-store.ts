import {CONTENT_CACHE_LIMIT, planCacheWrite, type CacheEntry} from '../core/cache-budget';
import type {CachedRepresentation, RepositoryContentCache} from '../core/githubRepository';
import {GITHUB_RAW, GitHubError, safeEtag, validId} from '../core/githubTransport';
import type {PurgeMarker, RepositoryAccess} from '../core/session';

const MAX_PAYLOAD_BYTES = 10 * 1024 * 1024;
const MAX_ENTRIES = 1024;
const KEY = /^([1-9][0-9]{0,15})\/([1-9][0-9]{0,15})\/(?:[0-9a-f]{40}|[0-9a-f]{64})\/(?:[0-9a-f]{40}|[0-9a-f]{64})\//;
const storageFailure = (): never => { throw new GitHubError('storage'); };
const size = (n: unknown): n is number => typeof n === 'number' && Number.isSafeInteger(n) && n >= 0;

type Checkpoint = () => void;
type Incoming = Readonly<{key: string; payloadBytes: number; etagBytes: number}>;
type Admission = Readonly<{limit: number; minimumFree: number; incoming: number}>;
type Inventory = Readonly<{
  entries: readonly CacheEntry[];
  free: number;
  reserved: number;
  incoming: number;
}>;

/**
 * Private install-local port. One owner of the cache namespace; any other writer to
 * the shared budget must coordinate reservations with it. Never treat ids as file paths.
 * Guarded calls must check immediately before reading/private mutation, including at
 * the publication point after async work. A failed guard or put cannot publish a row.
 */
export interface ContentCacheBackend {
  /** Bounded metadata only. Charge allocated bytes, including metadata; free is actual free space.
   * `reserved` covers other budget consumers (including staged/orphan data); `incoming`
   * covers peak *additional* allocation including replacement staging and journal growth. */
  inspect(maxEntries: number, incoming: Incoming | undefined, guard: Checkpoint): Promise<Inventory>;
  /** Enforce the body cap and 512-byte ETag cap before allocating/transferring either. */
  read(key: string, maxPayloadBytes: number, guard: Checkpoint): Promise<CachedRepresentation | null>;
  /** Update durable LRU order in already charged space; do not stage another body. */
  touch(key: string, lastUsed: number, guard: Checkpoint): Promise<true>;
  /** Atomic durable replacement; no partial material becomes readable. Confirm admission
   * at allocation (including other reservations and actual free space); fail on drift. */
  put(key: string, value: CachedRepresentation, lastUsed: number, admission: Admission, guard: Checkpoint): Promise<true>;
  /** Durable deletion without new uncharged allocation. */
  evict(key: string, guard: Checkpoint): Promise<true>;
  /** Include staged, orphaned, index and journal data. No scope means this installation. */
  purge(scope?: PurgeMarker): Promise<true>;
  /** Check actual durable state, not the catalog or a previous operation's return value. */
  verifyPurged(scope?: PurgeMarker): Promise<boolean>;
}

export interface ContentCacheStore extends RepositoryContentCache {
  purge(scope: PurgeMarker): Promise<void>;
  verify(scope: PurgeMarker): Promise<boolean>;
  purgeInstallation(): Promise<void>;
  verifyInstallation(): Promise<boolean>;
}

function scopeOf(key: string) {
  const match = KEY.exec(key);
  if (!match || key.slice(match[0].length) !== GITHUB_RAW) return;
  const accountId = Number(match[1]);
  const repositoryId = Number(match[2]);
  if (validId(accountId) && validId(repositoryId)) return {accountId, repositoryId};
}

function validRepresentation(value: CachedRepresentation | null): value is CachedRepresentation {
  return !!value && typeof value.etag === 'string' && value.etag.endsWith('"') && safeEtag(value.etag) &&
    value.bytes instanceof Uint8Array && value.bytes.byteLength <= MAX_PAYLOAD_BYTES;
}

/** Creates no files: inject only an independently verified private backing port. */
export function createContentCacheStore(backend: ContentCacheBackend, options: Readonly<{
  limit?: number; minimumFree?: number; maxEntries?: number;
}> = {}): ContentCacheStore {
  const {limit = CONTENT_CACHE_LIMIT, minimumFree = 0, maxEntries = MAX_ENTRIES} = options;
  if (!size(limit) || limit > CONTENT_CACHE_LIMIT || !size(minimumFree) || !size(maxEntries) || maxEntries < 1 || maxEntries > MAX_ENTRIES) throw new RangeError('Invalid content cache limits');
  let queue: Promise<unknown> = Promise.resolve();

  function serial<T>(operation: () => Promise<T>, guard?: Checkpoint): Promise<T> {
    const task = queue.then(async () => {
      guard?.();
      try {
        const result = await operation();
        guard?.();
        return result;
      } catch {
        // Preserve the current permit's error, but never forward backing diagnostics.
        guard?.();
        return storageFailure();
      }
    });
    queue = task.catch(() => {});
    return task;
  }

  async function checkpoint<T>(guard: Checkpoint, operation: () => Promise<T>) {
    guard();
    const result = await operation();
    guard();
    return result;
  }

  function authorize(key: string, access: RepositoryAccess): Checkpoint {
    const scope = scopeOf(key);
    const guard = () => access.assert();
    guard();
    if (!scope || scope.accountId !== access.accountId || scope.repositoryId !== access.repository.id) throw new GitHubError('denied');
    return guard;
  }

  async function inspect(guard: Checkpoint, incoming?: Incoming) {
    const state = await checkpoint(guard, () => backend.inspect(maxEntries, incoming, guard));
    if (!Array.isArray(state.entries) || state.entries.length > maxEntries || !size(state.free) || !size(state.reserved) || !size(state.incoming)) return storageFailure();
    if (incoming ? state.incoming < incoming.key.length + incoming.payloadBytes + incoming.etagBytes : state.incoming !== 0) return storageFailure();
    const ids = new Set<string>();
    let lastUsed = 0;
    for (const row of state.entries) {
      if (typeof row.id !== 'string' || !scopeOf(row.id) || ids.has(row.id) || !size(row.bytes) || row.bytes <= row.id.length || !validId(row.lastUsed)) return storageFailure();
      ids.add(row.id);
      lastUsed = Math.max(lastUsed, row.lastUsed);
    }
    if (!size(lastUsed + 1)) return storageFailure();
    return {...state, nextUse: lastUsed + 1};
  }

  function checkedScope(scope: PurgeMarker): PurgeMarker {
    const {accountId, repositoryId} = scope;
    if (!validId(accountId) || (repositoryId !== undefined && !validId(repositoryId))) throw new GitHubError('invalid');
    return repositoryId === undefined ? {accountId} : {accountId, repositoryId};
  }

  function purge(scope?: PurgeMarker) {
    return serial(async () => { if (await backend.purge(scope) !== true) storageFailure(); });
  }
  function verify(scope?: PurgeMarker) {
    return serial(async () => (await backend.verifyPurged(scope)) === true);
  }

  return {
    async read(key, access) {
      const guard = authorize(key, access);
      return serial(async () => {
        const state = await inspect(guard);
        const row = state.entries.find(entry => entry.id === key);
        if (!row) return null;
        const maxBytes = Math.min(MAX_PAYLOAD_BYTES, row.bytes - key.length);
        const value = await checkpoint(guard, () => backend.read(key, maxBytes, guard));
        if (!validRepresentation(value) || value.bytes.byteLength + value.etag.length > row.bytes - key.length) return storageFailure();
        const result = {etag: value.etag, bytes: new Uint8Array(value.bytes)};
        if (await checkpoint(guard, () => backend.touch(key, state.nextUse, guard)) !== true) return storageFailure();
        return result;
      }, guard);
    },
    async write(key, representation, access) {
      const guard = authorize(key, access);
      if (!validRepresentation(representation)) return;
      return serial(async () => {
        // The repository supplies a detached snapshot. Copy only the active write,
        // not each queued request; callers must not change its input until settled.
        if (!validRepresentation(representation)) return;
        const value = {etag: representation.etag, bytes: new Uint8Array(representation.bytes)};
        const incoming = {key, etagBytes: value.etag.length, payloadBytes: value.bytes.byteLength};
        const protectedIds = new Set([key]);
        let state = await inspect(guard, incoming);
        for (;;) {
          const plan = planCacheWrite(state.entries, protectedIds, {limit, minimumFree, free: state.free, reserved: state.reserved, incoming: state.incoming});
          if (plan.kind === 'blocked') return;
          let victim = plan.evict[0];
          if (victim === undefined && state.entries.length === maxEntries && !state.entries.some(entry => entry.id === key)) {
            victim = [...state.entries].sort((a, b) => a.lastUsed - b.lastUsed || (a.id < b.id ? -1 : 1))[0].id;
          }
          if (victim === undefined) {
            const admission = {limit, minimumFree, incoming: state.incoming};
            if (await checkpoint(guard, () => backend.put(key, value, state.nextUse, admission, guard)) !== true) return storageFailure();
            return;
          }
          const previousCount = state.entries.length;
          if (await checkpoint(guard, () => backend.evict(victim, guard)) !== true) return storageFailure();
          // Fresh free space matters: logical eviction may not reclaim physical blocks.
          state = await inspect(guard, incoming);
          if (state.entries.length >= previousCount || state.entries.some(entry => entry.id === victim)) return storageFailure();
        }
      }, guard);
    },
    async purge(scope) { await purge(checkedScope(scope)); },
    async verify(scope) { return verify(checkedScope(scope)); },
    purgeInstallation: () => purge(),
    verifyInstallation: () => verify(),
  };
}
