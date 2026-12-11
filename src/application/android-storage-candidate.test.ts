import { expect, test } from 'bun:test';
import type { CachedRepresentation } from '../core/githubRepository';
import type { ContentCacheBackend } from '../integration/content-cache-store';
import type { SavedPosition } from '../integration/reading-persistence';
import { clock, deferred, json } from '../../tests/auth/helpers';
import { initialPair, inventory, repo } from '../../tests/auth/sessionFixtures';
import { resolveReaderContent } from '../ui/reading';
import { createAndroidStorageCandidate, type AndroidStorageCandidateOwner } from './android-storage-candidate';

const chapter = '# Opening\n\nSynthetic chapter text.';
const anchor = 'opening';
const sha = (digit: string) => digit.repeat(40);
const config = JSON.stringify({ version: 1, bookshelf: [{ id: 'book', label: 'Sample', shelf: 'fiction',
  editions: [{ id: 'first', label: 'First', chapters: [{ id: 'one', label: 'Opening', path: 'chapter.md' }] }] }] });
const blob = (path: string, digit: string, content: string) => ({ path, type: 'blob', mode: '100644', sha: sha(digit), size: content.length });

type CacheRow = { value: CachedRepresentation; bytes: number; lastUsed: number };
type PersistentFixture = { rows: [string, CacheRow][]; record: string | null; positions: SavedPosition[];
  pending: [number, number] | null; interruptedClear: [number, number] | null };
type StartupInput = Omit<PersistentFixture, 'rows'> & {
  rows: [string, Omit<CacheRow, 'value'> & { value: { etag: string; bytes: number[] } }][];
};

// Native process-local state is never included in the durable snapshot.
function fixtureOwner(from?: PersistentFixture, processBoundary = { awaitingLogout: null as number | null }) {
  const initial = from && structuredClone(from);
  const rows = new Map<string, CacheRow>(initial?.rows);
  const matches = (id: string) => pending && id.startsWith(pending[1] ? `${pending.join('/')}/` : `${pending[0]}/`);
  let positions: SavedPosition[] = initial?.positions ?? [];
  let record: string | null = initial?.record ?? null;
  let pending: [number, number] | null = initial?.pending ?? null;
  let refuseVerification = false;
  let failClear = false;
  let interruptedClear: [number, number] | null = initial?.interruptedClear ?? null;
  let finishCount = 0;
  let clearCount = 0;
  const charge = (key: string, etag: number, bytes: number) => key.length + etag + bytes + 32;
  const cache: ContentCacheBackend = {
    async inspect(_max, incoming, guard) {
      guard();
      if (pending) throw new Error('pending');
      return { entries: Array.from(rows, ([id, { bytes, lastUsed }]) => ({ id, bytes, lastUsed })), free: 100_000,
        reserved: 0, incoming: incoming ? charge(incoming.key, incoming.etagBytes, incoming.payloadBytes) : 0 };
    },
    async read(key, _max, guard) { guard(); if (pending) throw new Error('pending'); return rows.get(key)?.value ?? null; },
    async touch(key, lastUsed, guard) { guard(); rows.get(key)!.lastUsed = lastUsed; return true; },
    async put(key, value, lastUsed, _admission, guard) {
      guard(); if (pending) throw new Error('pending');
      rows.set(key, { value, lastUsed, bytes: charge(key, value.etag.length, value.bytes.length) }); return true;
    },
    async evict(key, guard) { guard(); rows.delete(key); return true; },
    async purge() { throw new Error('purge must be owned by the journal'); },
    async verifyPurged() { throw new Error('verification must be owned by the journal'); },
  };
  const owner: AndroidStorageCandidateOwner = {
    cache,
    reading: {
      loadPositions: () => positions,
      savePosition(_scope, position) { positions = [{ ...position, order: 1 }]; return true; },
      loadSize: () => undefined, saveSize: () => true,
    },
    async isUnlocked() { return true; },
    closeForLogout(account) { processBoundary.awaitingLogout = account; return true; },
    async readSession() {
      if (processBoundary.awaitingLogout !== null) throw new Error('process closed');
      return record;
    },
    async writeSession(value) { record = value; return true; },
    async readPendingPurge() {
      if (processBoundary.awaitingLogout !== null) throw new Error('process closed before journal');
      if (interruptedClear) throw new Error('unacknowledged clear');
      return pending;
    },
    async beginPurge(account, repository) {
      if (interruptedClear && (interruptedClear[0] !== account || interruptedClear[1] !== repository)) return false;
      interruptedClear = null;
      pending = [account, repository];
      processBoundary.awaitingLogout = null;
      return true;
    },
    async finishPurge() {
      if (!pending || pending[1] !== 0) throw new Error('expected account purge');
      finishCount++;
      record = null; positions = [];
      for (const id of rows.keys()) if (matches(id)) rows.delete(id);
      return true;
    },
    async verifyPurge() { return !refuseVerification && record === null && positions.length === 0 && ![...rows.keys()].some(matches); },
    async clearPurge() {
      if (await owner.verifyPurge() !== true) throw new Error('not verified');
      if (failClear) {
        failClear = false; interruptedClear = pending; pending = null;
        throw new Error('sync failed');
      }
      clearCount++;
      pending = null; return true;
    },
  };
  return { owner, rows, snapshot: (): PersistentFixture => structuredClone({ rows: [...rows], record, pending, positions, interruptedClear }),
    pending: () => pending !== null, refuseVerification(value: boolean) { refuseVerification = value; },
    failNextClear() { failClear = true; }, counts: () => [finishCount, clearCount] };
}

async function until(check: () => boolean) {
  for (let i = 0; i < 500; i++) { if (check()) return; await Bun.sleep(1); }
  throw new Error('Timed out waiting for the synthetic application');
}

test('the Android candidate restores a scoped position and conditional body, then gates startup on verified purge', async () => {
  const disk = fixtureOwner();
  await disk.owner.writeSession(JSON.stringify({ phase: 'ready', clientId: 'Iv1.synthetic', accountId: 7,
    generation: 1, repositoryIds: [4], pair: initialPair }));
  let conditional = false;
  let cacheOnly = false;
  let calls = 0;
  const make = () => createAndroidStorageCandidate(disk.owner, {
    clock: clock(), lifecycle: { isActive: () => true, subscribe: () => () => {} },
    openBrowser: async () => { throw new Error('fixture must not open a browser'); },
    async fetch(url, request) {
      calls++;
      const prefix = '/repos/sample-owner/fixture';
      const pathname = new URL(url).pathname;
      if (pathname === prefix) return json(repo);
      if (pathname === `${prefix}/branches/main`) return json({ name: 'main', commit: { sha: sha('1'), commit: { tree: { sha: sha('2') } } } });
      if (pathname === `${prefix}/git/trees/${sha('2')}`) return json({ sha: sha('2'), truncated: false,
        tree: [blob('naikan.json', '3', config), blob('chapter.md', '4', chapter)] });
      if (pathname === `${prefix}/git/blobs/${sha('3')}`) return new Response(config);
      if (pathname === `${prefix}/git/blobs/${sha('4')}`) {
        if (!cacheOnly) return new Response(chapter, { headers: { ETag: '"synthetic"' } });
        conditional = new Headers(request.headers).get('If-None-Match') === '"synthetic"';
        return new Response(null, { status: 304 });
      }
      return inventory(url) ?? json({}, { status: 500 });
    },
  });
  const first = make();
  const stop = first.attach();
  await until(() => first.data.books.length === 1);
  const open = (application: ReturnType<typeof make>) => {
    const [book] = application.data.books;
    const [edition] = book.editions;
    const [part] = edition.chapters;
    return { selection: { book: book.id, edition: edition.id, chapter: part.id, anchor },
      content: application.data.chapter?.(book.id, edition.id, part.id) };
  };
  await until(() => open(first).content?.status === 'ready');
  expect(first.store.savePosition(open(first).selection)).toBe(true);
  expect(disk.rows.size).toBe(1);
  stop();

  cacheOnly = true;
  const second = make();
  const stopSecond = second.attach();
  await until(() => second.data.books.length === 1);
  await until(() => open(second).content?.status === 'ready');
  expect(conditional).toBe(true);
  expect(second.store.load().positions).toEqual([open(second).selection]);
  disk.refuseVerification(true);
  await second.logout();
  expect(disk.rows.size).toBe(0);
  expect(disk.pending()).toBe(true);
  expect(second.data.books).toEqual([]);
  stopSecond();

  const third = make();
  const before = calls;
  const stopThird = third.attach();
  await until(() => third.getSnapshot().state === 'failed');
  expect(calls).toBe(before);
  expect(disk.pending()).toBe(true);
  disk.refuseVerification(false);
  await third.retry();
  expect(third.getSnapshot().state).toBe('disconnected');
  expect(disk.pending()).toBe(false);
  stopThird();
});

test('explicit retry completes an interrupted clear on the same Android candidate owner', async () => {
  const disk = fixtureOwner();
  await disk.owner.writeSession(JSON.stringify({ phase: 'ready', clientId: 'Iv1.synthetic', accountId: 7,
    generation: 1, repositoryIds: [4], pair: initialPair }));
  const application = createAndroidStorageCandidate(disk.owner, {
    clock: clock(), lifecycle: { isActive: () => true, subscribe: () => () => {} },
    openBrowser: async () => { throw new Error('fixture must not open a browser'); },
    async fetch(url) { return inventory(url) ?? json({}, { status: 500 }); },
  });
  const detach = application.attach();
  try {
    await until(() => application.getSnapshot().state === 'authorized');
    disk.failNextClear();
    await application.logout();
    expect(application.getSnapshot().state).toBe('failed');
    expect(application.data.books).toEqual([]);
    expect(disk.counts()).toEqual([1, 0]);
    await expect(disk.owner.readPendingPurge()).rejects.toThrow('unacknowledged clear');
    await application.retry();
    expect(application.getSnapshot().state).toBe('disconnected');
    expect(disk.counts()).toEqual([2, 1]);
    expect(await disk.owner.readPendingPurge()).toBeNull();
  } finally { detach(); }
});

test('startup clear failure stays closed until explicit same-owner retry completes', async () => {
  const disk = fixtureOwner();
  await disk.owner.beginPurge(7, 0);
  disk.failNextClear();
  let fetches = 0;
  let onActive: (active: boolean) => void = () => {};
  const application = createAndroidStorageCandidate(disk.owner, {
    clock: clock(), lifecycle: { isActive: () => true, subscribe: listener => { onActive = listener; return () => {}; } },
    openBrowser: async () => { throw new Error('fixture must not open a browser'); },
    async fetch() { fetches++; return json({}, { status: 500 }); },
  });
  const detach = application.attach();
  try {
    await until(() => application.getSnapshot().state === 'failed');
    expect(disk.counts()).toEqual([1, 0]);
    onActive(false);
    onActive(true);
    await until(() => application.getSnapshot().state === 'failed');
    expect(disk.counts()).toEqual([1, 0]);
    await application.retry();
    expect(application.getSnapshot().state).toBe('disconnected');
    expect(disk.counts()).toEqual([2, 1]);
    expect(fetches).toBe(0);
  } finally { detach(); }
});

const savedSession = JSON.stringify({ phase: 'ready', clientId: 'Iv1.synthetic', accountId: 7,
  generation: 1, repositoryIds: [4], pair: initialPair });
const paragraph = 'The saved synthetic paragraph.';
const targetBody = `${chapter}\n\n${paragraph}`;
const targetConfig = JSON.stringify({ version: 1, bookshelf: [{ id: 'book', label: 'Sample', shelf: 'fiction', editions: [
  { id: 'first', label: 'First', chapters: [{ id: 'one', label: 'Opening', path: 'chapter.md' }] },
  { id: 'second', label: 'Second', chapters: [{ id: 'two', label: 'Target', path: 'target.md' }] },
] }] });

const candidate = (owner: AndroidStorageCandidateOwner, fetch: Parameters<typeof createAndroidStorageCandidate>[1]['fetch']) =>
  createAndroidStorageCandidate(owner, {
    clock: clock(), lifecycle: { isActive: () => true, subscribe: () => () => {} }, fetch,
    openBrowser: async () => { throw new Error('Synthetic fixture must stay offline'); },
  });

// The exact tree has no notice channel. Assert its absence as a runtime RED,
// not as an import or type-check error on that tree.
const logoutStatus = (app: ReturnType<typeof candidate>): unknown => Reflect.get(app.getSnapshot(), 'logoutStatus');

test('the Android candidate rejects an owner missing synchronous logout closure before admission', () => {
  const disk = fixtureOwner();
  let portReads = 0;
  const owner = { ...disk.owner, closeForLogout: undefined,
    get reading() { portReads++; return disk.owner.reading; },
    get cache() { portReads++; return disk.owner.cache; },
    async readSession() { portReads++; return disk.owner.readSession(); },
  };
  let error: unknown;
  try {
    candidate(owner as unknown as AndroidStorageCandidateOwner, async () => {
      portReads++;
      return json({}, { status: 500 });
    });
  } catch (cause) { error = cause; }
  expect(error instanceof Error && error.message).toBe('storage');
  expect(portReads).toBe(0);
});

function sampleRepository(url: string) {
  const prefix = '/repos/sample-owner/fixture';
  const path = new URL(url).pathname;
  if (path === prefix) return json(repo);
  if (path === `${prefix}/branches/main`) return json({ name: 'main', commit: { sha: sha('1'), commit: { tree: { sha: sha('2') } } } });
  if (path === `${prefix}/git/trees/${sha('2')}`) return json({ sha: sha('2'), truncated: false,
    tree: [blob('naikan.json', '3', targetConfig), blob('chapter.md', '4', chapter), blob('target.md', '5', targetBody)] });
  if (path === `${prefix}/git/blobs/${sha('3')}`) return new Response(targetConfig);
  if (path === `${prefix}/git/blobs/${sha('4')}`) return new Response(chapter);
  if (path === `${prefix}/git/blobs/${sha('5')}`) return new Response(targetBody, { headers: { ETag: '"synthetic"' } });
}

async function ready<T>(load: () => T | undefined): Promise<T> {
  let result: T | undefined;
  await until(() => (result = load()) !== undefined);
  if (result === undefined) throw new Error('Missing synthetic result');
  return result;
}

const freshProcessTest = 'synthetic Android startup in an independent host process';
if (process.env.NAIKAN_ANDROID_STARTUP_CONTROL === '1') {
  test(freshProcessTest, async () => {
    const { input, parentPid } = await Bun.stdin.json() as { input: StartupInput; parentPid: number };
    expect(process.pid).not.toBe(parentPid);
    const durable: PersistentFixture = { ...input, rows: input.rows.map(([id, row]) => [id, {
      ...row, value: { ...row.value, bytes: Uint8Array.from(row.value.bytes) },
    }]) };
    const permission = deferred<Response>();
    let atRepositoryInventory = false;
    // New runtime and owner from a clone of durable input only. Its
    // cache LRU touches must not mutate the other arm's inputs.
    const application = candidate(fixtureOwner(durable).owner, async url => {
      if (new URL(url).pathname.endsWith('/repositories')) {
        atRepositoryInventory = true;
        return permission.promise;
      }
      if (new URL(url).pathname.endsWith('/git/blobs/' + sha('5'))) return new Response(null, { status: 304 });
      return sampleRepository(url) ?? inventory(url) ?? json({}, { status: 500 });
    });
    const stop = application.attach();
    try {
      await until(() => atRepositoryInventory);
      expect(application.data.books).toEqual([]);
      expect(application.data.repositories).toEqual([]);
      expect(application.store.load().positions).toEqual([]);
      expect(logoutStatus(application)).toBeUndefined();
      permission.resolve(json({ total_count: 1, repositories: [repo] }));
      const restored = await ready(() => {
        const book = application.data.books[0];
        if (!book) return;
        const landing = resolveReaderContent(book, {}, application.store.load().positions, application.data.chapter);
        if (landing.status !== 'ready' || !('target' in landing)) return;
        return { edition: landing.edition.label, chapter: landing.chapter.title, notice: landing.notice,
          paragraph: landing.chapter.blocks.find(block => block.id === landing.target.anchor)?.text };
      });
      expect(restored).toEqual({ edition: 'Second', chapter: 'Target', notice: undefined, paragraph });
      expect(logoutStatus(application)).toBeUndefined();
    } finally { permission.resolve(json({}, { status: 500 })); stop(); }
  });
}

async function checkFreshProcess(input: PersistentFixture) {
  const wire: StartupInput = { ...input, rows: input.rows.map(([id, row]) => [id, {
    ...row, value: { ...row.value, bytes: Array.from(row.value.bytes) },
  }]) };
  const child = Bun.spawn([process.execPath, 'test', import.meta.path, '--test-name-pattern', freshProcessTest], {
    stdin: new Blob([JSON.stringify({ input: wire, parentPid: process.pid })]),
    stdout: 'pipe', stderr: 'pipe', env: { ...process.env, NAIKAN_ANDROID_STARTUP_CONTROL: '1' },
    timeout: 4000,
  });
  const [exit, stdout, stderr] = await Promise.all([child.exited, new Response(child.stdout).text(), new Response(child.stderr).text()]);
  const report = stdout + stderr;
  if (exit !== 0 || !report.includes(`(pass) ${freshProcessTest}`)) {
    throw new Error(`Independent Android startup control failed (${exit}):\n${report}`);
  }
}

test('pre-record logout keeps a replacement runtime closed, but fresh processes restore only after a new grant', async () => {
  const processBoundary = { awaitingLogout: null as number | null };
  const disk = fixtureOwner(undefined, processBoundary);
  await disk.owner.writeSession(savedSession);
  let failInitialWrites = false;
  const owner = { ...disk.owner,
    async beginPurge(account: number, repository: number) {
      return failInitialWrites ? false : disk.owner.beginPurge(account, repository);
    },
    async writeSession(record: string) { return failInitialWrites ? false : disk.owner.writeSession(record); },
  };
  const seed = candidate(owner, async url => sampleRepository(url) ?? inventory(url) ?? json({}, { status: 500 }));
  const detach = seed.attach();
  const select = () => {
    const book = seed.data.books[0];
    const edition = book?.editions[1];
    const part = edition?.chapters[0];
    if (!book || !edition || !part) return;
    const content = seed.data.chapter?.(book.id, edition.id, part.id);
    if (content?.status !== 'ready') return;
    const block = content.value.blocks.find(block => block.role === 'paragraph' && block.text === paragraph);
    if (block) return { book: book.id, edition: edition.id, chapter: part.id, anchor: block.id };
  };
  try {
    const selection = await ready(select);
    const oldStore = seed.store;
    expect(oldStore.savePosition(selection)).toBe(true);
    expect(disk.snapshot().positions[0]).toMatchObject({ editionId: 'second', chapterId: 'two' });
    const forceStop = disk.snapshot();
    await checkFreshProcess(forceStop);
    expect(disk.snapshot()).toEqual(forceStop);

    failInitialWrites = true;
    const logout = seed.logout();
    expect(processBoundary.awaitingLogout).toBe(7);
    expect(seed.data.books).toEqual([]);
    expect(oldStore.savePosition(selection)).toBe(false);
    await logout;
    failInitialWrites = false;
    expect(seed.getSnapshot().state).toBe('failed');
    const failedNotice = logoutStatus(seed);
    expect(seed.data.chapter?.(selection.book, selection.edition, selection.chapter).status).toBe('locked');
    const failedExit = disk.snapshot();
    expect(failedExit).toEqual(forceStop);
    detach();
    const replacement = fixtureOwner(failedExit, processBoundary);
    const forbidden: string[] = [];
    const next = candidate({ ...replacement.owner,
      async readSession() { forbidden.push('credential'); return replacement.owner.readSession(); },
      reading: { ...replacement.owner.reading,
        loadPositions(scope) { forbidden.push('position'); return replacement.owner.reading.loadPositions(scope); },
      },
    }, async () => { forbidden.push('fetch'); return json({}, { status: 500 }); });
    const stopNext = next.attach();
    try {
      await until(() => next.getSnapshot().state === 'failed');
      expect(next.data.books).toEqual([]);
      expect(next.data.repositories).toEqual([]);
      expect(next.data.chapter?.(selection.book, selection.edition, selection.chapter).status).toBe('locked');
      expect(next.store.load().positions).toEqual([]);
      expect(logoutStatus(next)).not.toBe('complete');
      expect(forbidden).toEqual([]);
      expect(replacement.snapshot()).toEqual(failedExit);
    } finally { stopNext(); }
    await checkFreshProcess(failedExit);
    expect(failedNotice).toBe('incomplete');
  } finally { detach(); }
}, 12000);

const purgePhases = ['beginPurge', 'finishPurge', 'verifyPurge', 'clearPurge'] as const;
test.each(purgePhases)(
  'logout cannot advance past an unacknowledged %s; explicit retry completes it', async (fault: typeof purgePhases[number]) => {
    const disk = fixtureOwner();
    await disk.owner.writeSession(savedSession);
    const calls: string[] = [];
    const release = deferred<void>();
    let entered = false;
    let armed = true;
    async function step(name: typeof fault, work: () => Promise<unknown>) {
      calls.push(name);
      if (armed && name === fault) { entered = true; await release.promise; return false; }
      return work();
    }
    const app = candidate({ ...disk.owner,
      beginPurge(account, repository) {
        expect([account, repository]).toEqual([7, 0]);
        return step('beginPurge', () => disk.owner.beginPurge(account, repository));
      },
      finishPurge: () => step('finishPurge', disk.owner.finishPurge),
      verifyPurge: () => step('verifyPurge', disk.owner.verifyPurge),
      clearPurge: () => step('clearPurge', disk.owner.clearPurge),
      writeSession: record => armed && fault === 'beginPurge' ? Promise.resolve(false) : disk.owner.writeSession(record),
    }, async url => sampleRepository(url) ?? inventory(url) ?? json({}, { status: 500 }));
    const stop = app.attach();
    const completedAt: number[] = [];
    const unsubscribe = app.subscribe(() => {
      if (logoutStatus(app) === 'complete') completedAt.push(disk.counts()[1]);
    });
    try {
      await until(() => app.getSnapshot().state === 'authorized');
      const logout = app.logout();
      await until(() => entered);
      const prefix = purgePhases.slice(0, purgePhases.indexOf(fault) + 1);
      expect(calls).toEqual(prefix);
      expect(app.getSnapshot().state).toBe('checking');
      expect(app.data.books).toEqual([]);
      expect(app.store.load().positions).toEqual([]);
      expect(disk.counts()[1]).toBe(0);
      expect(logoutStatus(app)).not.toBe('complete');
      if (fault === 'beginPurge' || fault === 'finishPurge') expect(disk.snapshot().record).toBe(savedSession);
      release.resolve();
      await logout;
      expect(calls).toEqual(prefix);
      expect(app.getSnapshot().state).toBe('failed');
      expect(disk.counts()[1]).toBe(0);
      const failedNotice = logoutStatus(app);
      armed = false;
      await app.retry();
      expect(app.getSnapshot().state).toBe('disconnected');
      expect(disk.snapshot()).toMatchObject({ record: null, pending: null, positions: [], rows: [] });
      expect(disk.counts()[1]).toBe(1);
      expect(failedNotice).toBe('incomplete');
      expect(logoutStatus(app)).toBe('complete');
      expect(completedAt.length).toBeGreaterThan(0);
      expect(completedAt.every(acknowledged => acknowledged === 1)).toBe(true);
    } finally { release.resolve(); unsubscribe(); stop(); }
  },
);

test('a delayed chapter cannot publish UI or cache bytes after logout', async () => {
  const disk = fixtureOwner();
  await disk.owner.writeSession(savedSession);
  const body = deferred<Response>();
  let request: AbortSignal | null | undefined;
  let cachePublications = 0;
  const app = candidate({ ...disk.owner, cache: { ...disk.owner.cache,
    put(...input) { cachePublications++; return disk.owner.cache.put(...input); },
  } }, async (url, init) => {
    if (new URL(url).pathname.endsWith('/git/blobs/' + sha('5'))) { request = init.signal; return body.promise; }
    return sampleRepository(url) ?? inventory(url) ?? json({}, { status: 500 });
  });
  const stop = app.attach();
  try {
    const book = await ready(() => app.data.books[0]);
    const edition = book.editions[1], part = edition.chapters[0];
    const stale = app.getSnapshot();
    const target = { book: book.id, edition: edition.id, chapter: part.id, anchor };
    expect(stale.data.chapter?.(target.book, target.edition, target.chapter)?.status).toBe('loading');
    await until(() => !!request);
    const before = cachePublications;
    const logout = app.logout();
    expect(request?.aborted).toBe(true);
    body.resolve(new Response(targetBody, { headers: { ETag: '"late"' } }));
    await logout;
    expect(stale.data.chapter?.(target.book, target.edition, target.chapter)?.status).toBe('locked');
    expect(stale.store.savePosition(target)).toBe(false);
    expect(cachePublications).toBe(before);
    expect(disk.snapshot()).toMatchObject({ rows: [], positions: [], pending: null, record: null });
  } finally { body.resolve(new Response(null, { status: 500 })); stop(); }
});

const unreadableJournal = [
  { kind: 'partial', read: async () => [7] },
  { kind: 'unreadable', read: async () => { throw new Error('Synthetic I/O refusal'); } },
  { kind: 'corrupt', read: async () => [7, -1] },
  { kind: 'ambiguous', read: async () => [7, 0, 8] },
];
for (const { kind, read } of unreadableJournal) {
  test(`cold start with a ${kind} journal does not read credentials or guess a deletion scope`, async () => {
    const disk = fixtureOwner();
    await disk.owner.writeSession(savedSession);
    const before = disk.snapshot();
    const forbidden: string[] = [];
    const app = candidate({ ...disk.owner,
      readPendingPurge: read,
      async readSession() { forbidden.push('credential'); return disk.owner.readSession(); },
      async beginPurge() { forbidden.push('begin'); return false; },
      async finishPurge() { forbidden.push('erase'); return false; },
      async clearPurge() { forbidden.push('clear'); return false; },
    }, async () => { forbidden.push('fetch'); return json({}, { status: 500 }); });
    const stop = app.attach();
    try {
      await until(() => app.getSnapshot().state === 'failed');
      await app.retry();
      expect(app.data.books).toEqual([]);
      expect(app.store.load().positions).toEqual([]);
      expect(logoutStatus(app)).not.toBe('complete');
      expect(forbidden).toEqual([]);
      expect(disk.snapshot()).toEqual(before);
    } finally { stop(); }
  });
}