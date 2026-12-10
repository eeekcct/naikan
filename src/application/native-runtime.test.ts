import { expect, test } from 'bun:test';
import { DEVICE_VERIFICATION_URL } from '../core/githubDevice';
import type { RepositoryContentCache } from '../core/githubRepository';
import type { GitHubFetch } from '../core/githubTransport';
import { clock, deferred, json } from '../../tests/auth/helpers';
import { initialPair, inventory, repo, setupStorage } from '../../tests/auth/sessionFixtures';
import { createNativeApplication, type NativeApplicationPorts } from './native-runtime';
import { createAndroidValidationApplication } from './android-validation';
import type { ReadingPersistence, ReadingScope, SavedPosition } from '../integration/reading-persistence';
import { resolveReaderContent } from '../ui/reading';

const clientId = 'Iv1.synthetic';
const device = { device_code: 'fixture_device', user_code: 'ABCD-EFGH', verification_uri: DEVICE_VERIFICATION_URL, interval: 5, expires_in: 60 };
const issued = { access_token: 'ghu_first', refresh_token: 'ghr_first', expires_in: 3600, refresh_token_expires_in: 7200, token_type: 'bearer' };
const syntheticFetch: GitHubFetch = async url => inventory(url) ?? (url.endsWith('/code') ? json(device) :
  url.endsWith('/access_token') ? json(issued) : json({}, { status: 500 }));
async function settle() { for (let i = 0; i < 120; i++) await Promise.resolve(); }
async function until(check: () => boolean) {
  for (let attempt = 0; attempt < 100; attempt++) {
    if (check()) return;
    await Bun.sleep(1);
  }
  throw new Error('Synthetic application did not publish the expected state');
}

function setup(fetch: GitHubFetch = syntheticFetch, active = true) {
  const time = clock();
  const listeners = new Set<(active: boolean) => void>();
  const storage = setupStorage();
  const calls: string[] = [];
  const opened: string[] = [];
  let reads = 0;
  const sizes = new Map([[7, 22]]);
  const records = new Map<string, string>();
  const scopeKey = (scope: ReadingScope) => `${scope.accountId}/${scope.repositoryId}`;
  const positions = (scope: ReadingScope = { accountId: 7, repositoryId: 4 }): SavedPosition[] => JSON.parse(records.get(scopeKey(scope)) ?? '[]');
  const positionReads: ReadingScope[] = [];
  const positionWrites: ReadingScope[] = [];
  let order = 0;
  const readingStore: ReadingPersistence = {
    loadSize(accountId) { reads++; return sizes.get(accountId); },
    saveSize(accountId, size) { sizes.set(accountId, size); return true; },
    loadPositions(scope) { positionReads.push(scope); return positions(scope); },
    savePosition(scope, position) {
      positionWrites.push(scope);
      const previous = positions(scope).filter(item => item.workId !== position.workId || item.editionId !== position.editionId);
      records.set(scopeKey(scope), JSON.stringify([...previous, { ...position, order: ++order }].slice(-100)));
      return true;
    },
  };
  const purge = storage.storage.purgeData;
  const verify = storage.storage.verifyPurged;
  const purgedKeys = ({ accountId, repositoryId }: { accountId: number; repositoryId?: number }) => [...records.keys()]
    .filter(key => repositoryId === undefined ? key.startsWith(`${accountId}/`) : key === `${accountId}/${repositoryId}`);
  storage.storage.purgeData = async marker => {
    for (const key of purgedKeys(marker)) records.delete(key);
    if (marker.repositoryId === undefined) sizes.delete(marker.accountId);
    await purge(marker);
  };
  storage.storage.verifyPurged = async marker => purgedKeys(marker).length === 0 &&
    (marker.repositoryId !== undefined || !sizes.has(marker.accountId)) && await verify(marker);
  const ports: NativeApplicationPorts & { contentCache: RepositoryContentCache } = {
    clock: time, sessionStorage: storage.storage,
    readingStore,
    lifecycle: { isActive: () => active, subscribe(fn: (active: boolean) => void) { listeners.add(fn); return () => { listeners.delete(fn); }; } },
    async openBrowser(url: string) { opened.push(url); },
    fetch: ((url, req) => { calls.push(url); return fetch(url, req); }) satisfies GitHubFetch,
    contentCache: { async read() { return null; }, async write() {} },
  };
  const makeApplication = () => createNativeApplication(ports);
  const makeValidation = () => createAndroidValidationApplication(clientId, ports);
  return { app: makeApplication(), makeValidation, ports, time, storage, calls, opened, listeners, reads: () => reads,
    size: () => sizes.get(7), positions, positionReads, positionWrites, readingStore,
    foreground(next: boolean) { active = next; for (const listener of listeners) listener(next); } };
}

test('Android validation denies incomplete ports or absent and invalid App configuration before touching ports', async () => {
  const { ports, calls, listeners } = setup();
  let storageReads = 0;
  ports.sessionStorage.readPurge = async () => { storageReads++; return null; };
  const cacheWithoutWrite = { ...ports.contentCache };
  Reflect.deleteProperty(cacheWithoutWrite, 'write');
  const candidates = [createAndroidValidationApplication(), createAndroidValidationApplication(undefined, ports),
    createAndroidValidationApplication('12345', ports), createAndroidValidationApplication(clientId),
    ...Object.keys(ports).map(key => createAndroidValidationApplication(clientId, { ...ports, [key]: undefined })),
    createAndroidValidationApplication(clientId, { ...ports, contentCache: cacheWithoutWrite }),
  ];
  for (const app of candidates) {
    const stop = app.attach();
    expect(app.getSnapshot().state).toBe('disabled');
    expect(app.controller).toBeUndefined();
    expect(app.data.books).toEqual([]);
    await app.retry();
    stop();
  }
  expect(storageReads).toBe(0);
  expect(calls).toEqual([]);
  expect(listeners.size).toBe(0);
});

test('Android validation refuses a stored session for a different App before provider requests', async () => {
  const { makeValidation, storage, calls } = setup();
  await storage.storage.writeSession({ phase: 'ready', clientId: 'Iv1.other', accountId: 7, generation: 1, repositoryIds: [4], pair: initialPair });
  const app = makeValidation();
  const stop = app.attach();
  await until(() => app.getSnapshot().state === 'failed');
  expect(app.data.books).toEqual([]);
  expect(calls).toEqual([]);
  stop();
});

test('native release defaults to disabled, never a fixture or an empty authorized session', async () => {
  const app = createNativeApplication();
  const detach = app.attach();
  expect(app.getSnapshot().state).toBe('disabled');
  expect(app.controller).toBeUndefined();
  expect(app.data.access).toBe('disabled');
  expect(app.data.books).toEqual([]);
  expect(app.data.search('fixture', {})).toEqual([]);
  expect(app.data.document('unknown').status).toBe('locked');
  expect(app.data.chapter?.('book', 'edition', 'chapter').status).toBe('locked');
  await app.retry();
  await app.logout();
  expect(app.getSnapshot().state).toBe('disabled');
  detach();
});

test('device flow hands off to a durable session before exposing the repository or reading store', async () => {
  const { app, time, calls, opened, storage, reads, size } = setup();
  let entered = false;
  const durable = deferred<void>();
  const write = storage.storage.writeSession;
  storage.storage.writeSession = async record => { entered = true; await durable.promise; await write(record); };
  const stop = app.attach();
  await settle();
  expect(app.getSnapshot().state).toBe('disconnected');
  expect(calls).toEqual([]);
  expect(app.store.load().size).toBe(19);
  expect(reads()).toBe(0);
  const controller = app.controller!;
  const blur = controller.attach();
  await controller.start(clientId);
  expect(controller.getSnapshot().kind).toBe('waiting');
  expect(opened).toEqual([]);
  await controller.openVerification();
  expect(opened).toEqual([DEVICE_VERIFICATION_URL]);
  time.advance(5000);
  await settle();
  expect(entered).toBe(true);
  expect(app.getSnapshot().state).toBe('checking');
  expect(app.data.repositories).toEqual([]);
  blur(); // Handed off already: route blur must not cancel the durable transaction.
  durable.resolve();
  await settle();
  expect(app.getSnapshot().state).toBe('authorized');
  expect(app.data.repositories.map(repo => repo.label)).toEqual(['fixture']);
  expect(app.store.load().size).toBe(22);
  app.store.saveSize(30);
  expect(size()).toBe(30);
  expect(storage.record()?.phase).toBe('ready');
  const logout = app.logout();
  expect(app.data.access).toBe('checking');
  expect(app.data.repositories).toEqual([]);
  app.store.saveSize(16);
  await logout;
  expect(size()).toBeUndefined();
  expect(storage.record()).toBeNull();
  expect(app.getSnapshot().state).toBe('disconnected');
  stop();
});

test('restore cannot publish while inactive and foreground failure is not an empty inventory', async () => {
  let admit = true;
  const { app, storage, foreground, calls, reads, listeners } = setup(async url => {
    if (!admit) return json({}, { status: 400 });
    return inventory(url, []) ?? json({});
  }, false);
  await storage.storage.writeSession({ phase: 'ready', clientId, accountId: 7, generation: 1, repositoryIds: [], pair: initialPair });
  const stop = app.attach();
  await settle();
  expect(app.data.access).toBe('locked');
  expect(calls).toEqual([]);
  foreground(true);
  expect(app.data.access).toBe('checking');
  await settle();
  expect(app.getSnapshot().state).toBe('empty');
  expect(app.data.access).toBe('ready');
  app.store.load();
  expect(reads()).toBe(0);
  foreground(false);
  expect(app.data.access).toBe('locked');
  admit = false;
  foreground(true);
  await settle();
  expect(app.getSnapshot().state).toBe('failed');
  expect(app.data.repositories).toEqual([]);
  stop();
  expect(listeners.size).toBe(0);
});

test('lease expiry invalidates mounted consumers and blocks captured progress callbacks', async () => {
  const { app, storage, time, size } = setup();
  await storage.storage.writeSession({ phase: 'ready', clientId, accountId: 7, generation: 1, repositoryIds: [4], pair: initialPair });
  const stop = app.attach();
  await settle();
  expect(app.getSnapshot().state).toBe('authorized');
  let notified = false;
  const unsub = app.subscribe(() => { if (app.getSnapshot().state === 'locked') notified = true; });
  time.advance(300_000);
  expect(notified).toBe(true);
  expect(app.data.repositories).toEqual([]);
  app.store.saveSize(16);
  expect(size()).toBe(22);
  unsub();
  stop();
});

test('Android validation connects through Device Flow and resolves a pinned bookshelf chapter and resume position', async () => {
  const sha = (digit: string) => digit.repeat(40);
  const chapter = '# Opening\n\nSynthetic chapter text.';
  const config = JSON.stringify({ version: 1, bookshelf: [{ id: 'book', label: 'Sample', shelf: 'fiction',
    editions: [{ id: 'first', label: 'First', chapters: [{ id: 'one', label: 'Opening', path: 'chapter.md' }] }] }] });
  const blob = (path: string, digit: string, content: string) => ({ path, type: 'blob', mode: '100644', sha: sha(digit), size: content.length });
  let blockChapter = true;
  const chapterPath = `/git/blobs/${sha('4')}`;
  const { makeValidation, ports, time, calls, storage, foreground, positions, size, positionWrites } = setup(async (url, request) => {
    const pathname = new URL(url).pathname;
    const prefix = '/repos/sample-owner/fixture';
    if (pathname === prefix) return json(repo);
    if (pathname === `${prefix}/branches/main`) return json({ name: 'main', commit: { sha: sha('1'), commit: { tree: { sha: sha('2') } } } });
    if (pathname === `${prefix}/git/trees/${sha('2')}`) return json({ sha: sha('2'), truncated: false, tree: [blob('naikan.json', '3', config), blob('chapter.md', '4', chapter)] });
    if (pathname === `${prefix}/git/blobs/${sha('3')}`) return new Response(config);
    if (pathname === `${prefix}${chapterPath}`) return blockChapter ? json({}, { status: 400 }) : new Response(chapter, { headers: { etag: '"sample"' } });
    return syntheticFetch(url, request);
  });
  const cacheScopes: number[] = [];
  ports.contentCache.write = async (_key, _value, access) => {
    access.assert();
    cacheScopes.push(access.repository.id);
  };
  const app = makeValidation();
  const stop = app.attach();
  await until(() => app.getSnapshot().state === 'disconnected');
  const controller = app.controller!;
  const blur = controller.attach();
  await controller.start('Iv1.other');
  expect(controller.getSnapshot().kind).toBe('invalid-client-id');
  expect(calls).toEqual([]);
  await controller.start(clientId);
  expect(controller.getSnapshot().kind).toBe('waiting');
  time.advance(5000);
  await until(() => app.getSnapshot().state === 'authorized');
  expect(storage.record()?.phase).toBe('ready');
  blur();
  await until(() => app.data.books.length > 0 || app.data.index === 'partial');
  if (!app.data.books.length) throw new Error(JSON.stringify({ calls, state: app.getSnapshot().state,
    root: app.data.browse(app.data.repositories[0]?.id ?? '') }));
  expect(app.data.books.map(book => book.title)).toEqual(['Sample']);
  expect(calls.some(url => url.endsWith(chapterPath))).toBe(false);
  const [book] = app.data.books;
  const [edition] = book.editions;
  const [part] = edition.chapters;
  expect(part.blocks).toEqual([]);
  const open = () => app.data.chapter!(book.id, edition.id, part.id);
  expect(open()).toEqual({ status: 'loading' });
  await until(() => open().status !== 'loading');
  expect(open()).toEqual({ status: 'failed' });
  blockChapter = false;
  app.data.retry();
  await until(() => open().status === 'ready');
  expect(open()).toMatchObject({ status: 'ready', value: { blocks: [
    { id: 'opening', text: 'Opening' }, { text: 'Synthetic chapter text.' },
  ] } });
  expect(cacheScopes).toEqual([4]);
  const captured = app.getSnapshot();
  const target = { book: book.id, edition: edition.id, chapter: part.id, anchor: 'opening' };
  captured.store.saveSize(26);
  captured.store.savePosition(target);
  expect(positions()).toEqual([{ workId: 'book', editionId: 'first', chapterId: 'one', anchor: 'opening', order: 1 }]);
  expect(positionWrites).toEqual([{ accountId: 7, repositoryId: 4 }]);
  foreground(false);
  expect(captured.data.chapter!(book.id, edition.id, part.id)).toEqual({ status: 'locked' });
  expect(captured.store.load().positions).toEqual([]);
  foreground(true);
  await settle();
  expect(app.data.access).toBe('ready');
  captured.store.saveSize(16);
  expect(size()).toBe(26);
  expect(open()).toEqual({ status: 'missing' });
  const restored = (runtime: typeof app) => {
    const [next] = runtime.data.books;
    const [version] = next.editions;
    return { book: next.id, edition: version.id, chapter: version.chapters[0].id, anchor: 'opening' };
  };
  await until(() => app.data.books.length > 0);
  expect(restored(app).chapter).not.toBe(target.chapter);
  expect(app.store.load().positions).toEqual([restored(app)]);
  const current = restored(app);
  await until(() => app.data.chapter!(current.book, current.edition, current.chapter).status === 'ready');
  expect(captured.store.savePosition(current)).toBe(false);
  expect(app.store.savePosition(target)).toBe(false);
  expect(positionWrites).toHaveLength(1);
  stop();

  const restarted = makeValidation();
  const detach = restarted.attach();
  await until(() => restarted.data.books.length > 0);
  const resumed = restored(restarted);
  expect(resumed.chapter).not.toBe(target.chapter);
  expect(restarted.store.load().positions).toEqual([resumed]);
  const [currentBook] = restarted.data.books;
  const resolve = () => resolveReaderContent(currentBook, {}, restarted.store.load().positions, restarted.data.chapter);
  expect(resolve().status).toBe('loading');
  await until(() => resolve().status === 'ready');
  expect(resolve()).toMatchObject({ target: resumed });
  await restarted.logout();
  expect(positions()).toEqual([]);
  expect(size()).toBeUndefined();
  detach();
});

test('logout stays disconnected when a superseded repository recheck fails', async () => {
  const hold = deferred<Response>();
  let rechecking = false;
  let entered = false;
  const { app, storage } = setup(async (url, request) => {
    if (rechecking && url.endsWith('/user')) { entered = true; return hold.promise; }
    return syntheticFetch(url, request);
  });
  await storage.storage.writeSession({ phase: 'ready', clientId, accountId: 7, generation: 1, repositoryIds: [4], pair: initialPair });
  const stop = app.attach();
  await until(() => app.data.access === 'ready');
  rechecking = true;
  app.data.retry();
  await until(() => entered);
  await app.logout();
  hold.resolve(json({}, { status: 400 }));
  await settle();
  expect(app.getSnapshot().state).toBe('disconnected');
  expect(storage.record()).toBeNull();
  stop();
});
