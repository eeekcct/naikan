import {expect, test} from 'bun:test';
import {GITHUB_RAW, GitHubError, GitHubTransport} from '../../src/core/githubTransport';
import {GitHubRepositorySource, type CachedRepresentation} from '../../src/core/githubRepository';
import {GitHubSession, type PurgeMarker} from '../../src/core/session';
import {createContentCacheStore, type ContentCacheBackend} from '../../src/integration/content-cache-store';
import {clock, deferred, json} from '../auth/helpers';
import {fixture, inventory, repo, setupStorage} from '../auth/sessionFixtures';

const key = (id: number, accountId = 7, repositoryId = 4) => `${accountId}/${repositoryId}/${'a'.repeat(40)}/${id.toString(16).padStart(40, '0')}/${GITHUB_RAW}`;
const record = (value = 1, length = 2) => ({etag: '"sample"', bytes: new Uint8Array(length).fill(value)});
const charged = (id: string, value: CachedRepresentation) => id.length + value.etag.length + value.bytes.byteLength + 16;

function fakeDisk() {
  const entries = new Map<string, {value: CachedRepresentation; bytes: number; lastUsed: number}>();
  const artifacts = new Set<string>();
  const matches = (id: string, scope?: PurgeMarker) => !scope || id.startsWith(scope.repositoryId === undefined ? `${scope.accountId}/` : `${scope.accountId}/${scope.repositoryId}/`);
  let free = 10_000;
  let reserved = 0;
  let peak = 0;
  const used = () => [...entries.values()].reduce((total, item) => total + item.bytes, 0);
  const backend: ContentCacheBackend = {
    async inspect(maxEntries, incoming, guard) {
      guard();
      if (entries.size > maxEntries) throw new Error('index bound');
      return {entries: [...entries].map(([id, {bytes, lastUsed}]) => ({id, bytes, lastUsed})), free: Math.max(0, free - used()), reserved,
        incoming: incoming ? incoming.key.length + incoming.etagBytes + incoming.payloadBytes + 16 : 0};
    },
    async read(id, maxPayloadBytes, guard) {
      guard();
      const entry = entries.get(id);
      if (entry && entry.value.bytes.byteLength > maxPayloadBytes) throw new Error('blob bound');
      return entry?.value ?? null;
    },
    async touch(id, lastUsed, guard) { guard(); entries.get(id)!.lastUsed = lastUsed; return true; },
    async put(id, value, lastUsed, admission, guard) {
      guard();
      const bytes = charged(id, value);
      if (bytes > admission.incoming || used() + reserved + bytes > admission.limit || free - used() - bytes < admission.minimumFree) throw new Error('allocation refused');
      peak = Math.max(peak, used() + reserved + bytes);
      entries.set(id, {value, bytes, lastUsed});
      return true;
    },
    async evict(id, guard) { guard(); entries.delete(id); return true; },
    async purge(scope) {
      for (const id of entries.keys()) if (matches(id, scope)) entries.delete(id);
      for (const id of artifacts) if (matches(id, scope)) artifacts.delete(id);
      return true;
    },
    async verifyPurged(scope) { return ![...entries.keys(), ...artifacts].some(id => matches(id, scope)); },
  };
  return {backend, entries, artifacts, peak: () => peak, setFree(n: number) { free = n; }, setReserved(n: number) { reserved = n; }};
}

test('persisted representation is reusable under a new authorized lease and returned bytes are detached', async () => {
  const disk = fakeDisk();
  const {session} = await fixture();
  const value = record();
  await createContentCacheStore(disk.backend).write(key(1), value, session.access(4));
  value.bytes.fill(9);
  await session.setForeground(false);
  await session.setForeground(true);
  const reopened = createContentCacheStore(disk.backend);
  const hit = await reopened.read(key(1), session.access(4));
  expect(hit).toEqual(record());
  hit!.bytes.fill(8);
  expect(await reopened.read(key(1), session.access(4))).toEqual(record());
  expect(await reopened.read(key(2), session.access(4))).toBeNull();
});

test('a stale lease or mismatched cache scope cannot reach the backend', async () => {
  const disk = fakeDisk();
  let calls = 0;
  const cache = createContentCacheStore({...disk.backend, async inspect(...args) { calls++; return disk.backend.inspect(...args); }});
  const {session} = await fixture();
  const access = session.access(4);
  await expect(cache.read(key(1, 8), access)).rejects.toMatchObject({code: 'denied'});
  await expect(cache.write(key(1, 7, 5), record(), access)).rejects.toMatchObject({code: 'denied'});
  await expect(cache.read(`${key(1)}/extra`, access)).rejects.toMatchObject({code: 'denied'});
  await session.setForeground(false);
  await expect(cache.read(key(1), access)).rejects.toMatchObject({code: 'locked'});
  await expect(cache.write(key(1), record(), access)).rejects.toMatchObject({code: 'locked'});
  expect(calls).toBe(0);
});

test('malformed ETags and oversized inputs never get written', async () => {
  const disk = fakeDisk();
  const cache = createContentCacheStore(disk.backend);
  const {session} = await fixture();
  const access = session.access(4);
  await cache.write(key(1), {...record(), etag: 'bad\r\nheader'}, access);
  await cache.write(key(1), {...record(), etag: '"sample"\n'}, access);
  await cache.write(key(1), record(1, 10 * 1024 * 1024 + 1), access);
  expect(disk.entries.size).toBe(0);
  expect(disk.peak()).toBe(0);
});

test('a backend read failure is sanitized and does not poison the serial queue', async () => {
  const disk = fakeDisk();
  const {session} = await fixture();
  const access = session.access(4);
  const cache = createContentCacheStore(disk.backend);
  await cache.write(key(1), record(), access);
  const read = disk.backend.read;
  disk.backend.read = async () => { throw new Error('synthetic private diagnostic'); };
  await expect(cache.read(key(1), access)).rejects.toEqual(new GitHubError('storage'));
  disk.backend.read = read;
  expect(await cache.read(key(1), access)).toEqual(record());
});

test('concurrent admissions use durable LRU and do not cross the byte cap', async () => {
  const disk = fakeDisk();
  const {session} = await fixture();
  const access = session.access(4);
  const limit = charged(key(1), record()) * 2;
  let cache = createContentCacheStore(disk.backend, {limit});
  await Promise.all([cache.write(key(1), record(), access), cache.write(key(2), record(), access)]);
  expect(await cache.read(key(1), access)).toEqual(record());
  cache = createContentCacheStore(disk.backend, {limit});
  await cache.write(key(3), record(), access);
  expect([...disk.entries.keys()]).toEqual([key(1), key(3)]);
  expect(disk.peak()).toBe(limit);
});

test('accounts share the entry cap and the oldest row is evicted across numeric scopes', async () => {
  const disk = fakeDisk();
  const {session} = await fixture();
  const {session: other} = await fixture(async url => inventory(url, [repo], 8) ?? new Response('ok'));
  const cache = createContentCacheStore(disk.backend, {maxEntries: 1});
  await cache.write(key(1), record(), session.access(4));
  await cache.write(key(1, 8), record(), other.access(4));
  expect([...disk.entries.keys()]).toEqual([key(1, 8)]);
});

test('replacement reserves the old and new allocation and refuses impossible writes without eviction', async () => {
  const disk = fakeDisk();
  const {session} = await fixture();
  const access = session.access(4);
  const allocation = charged(key(1), record());
  const cache = createContentCacheStore(disk.backend, {limit: allocation * 2, minimumFree: 1});
  await cache.write(key(1), record(), access);
  await cache.write(key(2), record(), access);
  disk.setReserved(1);
  await cache.write(key(1), record(2), access);
  expect([...disk.entries.keys()]).toEqual([key(1), key(2)]);
  expect(await cache.read(key(1), access)).toEqual(record());
  disk.setReserved(0);
  await cache.write(key(1), record(2), access);
  expect([...disk.entries.keys()]).toEqual([key(1)]);
  expect(await cache.read(key(1), access)).toEqual(record(2));
  expect(disk.peak()).toBe(allocation * 2);
});

test('admission rechecks actual free space after eviction before attempting a write', async () => {
  const disk = fakeDisk();
  const evict = disk.backend.evict;
  disk.backend.evict = async (...args) => {
    const ack = await evict(...args);
    disk.setFree(0); // e.g. other device activity consumed the reclaimed space
    return ack;
  };
  const {session} = await fixture();
  const access = session.access(4);
  const allocation = charged(key(1), record());
  const cache = createContentCacheStore(disk.backend, {minimumFree: 20});
  await cache.write(key(1), record(), access);
  disk.setFree(allocation + 20);
  await cache.write(key(2), record(), access);
  expect(disk.entries.size).toBe(0);
  expect(await cache.read(key(2), access)).toBeNull();
});

test('an eviction acknowledgement without a catalog change cannot authorize allocation', async () => {
  const disk = fakeDisk();
  const {session} = await fixture();
  const access = session.access(4);
  const allocation = charged(key(1), record());
  const cache = createContentCacheStore(disk.backend, {limit: allocation});
  await cache.write(key(1), record(), access);
  disk.backend.evict = async () => true;
  await expect(cache.write(key(2), record(), access)).rejects.toMatchObject({code: 'storage'});
  expect([...disk.entries.keys()]).toEqual([key(1)]);
  expect(disk.peak()).toBe(allocation);
});

test('a backend result exceeding the supplied read cap cannot be returned', async () => {
  const disk = fakeDisk();
  const {session} = await fixture();
  const access = session.access(4);
  const cache = createContentCacheStore(disk.backend);
  await cache.write(key(1), record(), access);
  let receivedCap: number | undefined;
  disk.backend.read = async (_id, cap) => { receivedCap = cap; return record(1, cap + 1); };
  await expect(cache.read(key(1), access)).rejects.toMatchObject({code: 'storage'});
  expect(receivedCap).toBe(charged(key(1), record()) - key(1).length);
});

test('revocation during a pending read discards the body without touching recency', async () => {
  const disk = fakeDisk();
  const {session, time} = await fixture();
  const access = session.access(4);
  const cache = createContentCacheStore(disk.backend);
  await cache.write(key(1), record(), access);
  const read = disk.backend.read;
  const entered = deferred<void>();
  const reply = deferred<void>();
  disk.backend.read = async (...args) => {
    const result = await read(...args);
    entered.resolve();
    await reply.promise;
    return result;
  };
  const result = cache.read(key(1), access).catch((error: unknown) => error);
  await entered.promise;
  time.advance(300_000);
  reply.resolve();
  expect(await result).toMatchObject({code: 'locked'});
  expect(disk.entries.get(key(1))?.lastUsed).toBe(1);
});

test('logout during put preparation rejects both the in-flight and queued stale writes before publication', async () => {
  const disk = fakeDisk();
  const cache = createContentCacheStore(disk.backend);
  const store = setupStorage();
  const purgeData = store.storage.purgeData;
  store.storage.purgeData = async marker => { await cache.purge(marker); await purgeData(marker); };
  store.storage.verifyPurged = marker => cache.verify(marker);
  const {session} = await fixture(undefined, store);
  const access = session.access(4);
  const entered = deferred<void>();
  const prepared = deferred<void>();
  const put = disk.backend.put;
  disk.backend.put = async (...args) => { entered.resolve(); await prepared.promise; return put(...args); };
  const first = session.commitRepositoryData(access, () => cache.write(key(1), record(), access)).catch((error: unknown) => error);
  await entered.promise;
  const queued = cache.write(key(2), record(), access).catch((error: unknown) => error);
  const logout = session.logout();
  prepared.resolve();
  expect(await first).toMatchObject({code: 'locked'});
  expect(await queued).toMatchObject({code: 'locked'});
  await logout;
  expect(disk.peak()).toBe(0);
  expect(disk.entries.size).toBe(0);
  expect(store.marker()).toBeNull();
});

test('repository, account, and installation purges include temporary data and remain idempotent', async () => {
  const disk = fakeDisk();
  const repos = [repo, {...repo, id: 5, name: 'sample-extra'}];
  const {session} = await fixture(async url => inventory(url, repos) ?? new Response('ok'));
  const {session: other} = await fixture(async url => inventory(url, [repo], 8) ?? new Response('ok'));
  const cache = createContentCacheStore(disk.backend);
  const repoScope = {accountId: 7, repositoryId: 4};
  const accountScope = {accountId: 7};
  await cache.write(key(1), record(), session.access(4));
  await cache.write(key(1, 7, 5), record(), session.access(5));
  await cache.write(key(1, 8), record(), other.access(4));
  for (const artifact of ['7/4/stage', '7/5/stage', '8/4/stage', 'orphan']) disk.artifacts.add(artifact);
  await cache.purge(repoScope);
  await cache.purge(repoScope);
  expect(await cache.verify(repoScope)).toBe(true);
  expect(await cache.verify(accountScope)).toBe(false);
  expect([...disk.entries.keys()]).toEqual([key(1, 7, 5), key(1, 8)]);
  await cache.purge(accountScope);
  expect(await cache.verify(accountScope)).toBe(true);
  expect([...disk.entries.keys()]).toEqual([key(1, 8)]);
  expect([...disk.artifacts]).toEqual(['8/4/stage', 'orphan']);
  expect(await cache.verifyInstallation()).toBe(false);
  await cache.purgeInstallation();
  await cache.purgeInstallation();
  expect(await cache.verifyInstallation()).toBe(true);
});

test('unverified deletion leaves the session journal pending across restart', async () => {
  const disk = fakeDisk();
  const cache = createContentCacheStore(disk.backend);
  const store = setupStorage();
  const purge = disk.backend.purge;
  disk.backend.purge = async () => true;
  const purgeData = store.storage.purgeData;
  store.storage.purgeData = async marker => { await cache.purge(marker); await purgeData(marker); };
  store.storage.verifyPurged = cache.verify;
  const {session, time} = await fixture(undefined, store);
  await cache.write(key(1), record(), session.access(4));
  await expect(session.logout()).rejects.toMatchObject({code: 'storage'});
  expect(store.marker()).toEqual({accountId: 7});
  const restored = new GitHubSession(new GitHubTransport(async url => inventory(url) ?? new Response('ok'), time), store.storage);
  await expect(restored.startup()).rejects.toMatchObject({code: 'storage'});
  expect(restored.status).toBe('locked');
  disk.backend.purge = purge;
  await expect(restored.startup()).rejects.toMatchObject({code: 'storage'});
  expect(restored.logoutStatus).toBe('incomplete');
  expect(store.marker()).toEqual({accountId: 7});
  expect(disk.entries.size).toBe(1);
  await restored.retryPurge();
  expect(restored.status).toBe('disconnected');
  expect(restored.logoutStatus).toBe('complete');
  expect(store.marker()).toBeNull();
  expect(disk.entries.size).toBe(0);
});

test('repository source reuses an authorized 304 but a changed snapshot has no validator', async () => {
  const disk = fakeDisk();
  const sha = 'a'.repeat(40), tree = 'b'.repeat(40), blob = 'c'.repeat(40);
  let head = sha;
  const validators: (string | undefined)[] = [];
  const {session} = await fixture(async (url, request) => {
    const response = inventory(url);
    if (response) return response;
    if (url.endsWith('/fixture')) return json(repo);
    if (url.endsWith('/branches/main')) return json({name: 'main', commit: {sha: head, commit: {tree: {sha: tree}}}});
    if (url.endsWith(`/git/trees/${tree}`)) return json({sha: tree, truncated: false, tree: [{path: 'sample.md', mode: '100644', type: 'blob', sha: blob, size: 2}]});
    if (!url.endsWith(`/git/blobs/${blob}`)) throw new Error('unexpected fixture request');
    validators.push(request.headers['If-None-Match']);
    return request.headers['If-None-Match'] === '"sample"' ? new Response(null, {status: 304}) : new Response('ok', {headers: {ETag: '"sample"'}});
  }, setupStorage(), clock());
  for (const commit of [sha, sha, 'd'.repeat(40)]) {
    head = commit;
    const source = new GitHubRepositorySource(session, createContentCacheStore(disk.backend));
    const snapshot = await source.resolve(4);
    await source.tree(snapshot);
    expect(new TextDecoder().decode(await source.blob(snapshot, 'sample.md'))).toBe('ok');
  }
  expect(validators).toEqual([undefined, '"sample"', undefined]);
});
