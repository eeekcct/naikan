import { expect, test } from 'bun:test';
import { clock } from '../../tests/auth/helpers';
import { repo } from '../../tests/auth/sessionFixtures';
import { DEVICE_VERIFICATION_URL } from '../core/githubDevice';
import { allowPrivateRoutes, composeAndroidApplication, type AndroidReleaseBindings } from './android-release';

function bindings(onOpen: (url: string) => void, respond?: (url: string) => string): AndroidReleaseBindings {
  const exchanges = new Map<number, { status: number; body: string; delivered: boolean; read: boolean }>();
  let sequence = 0;
  return {
    clock: clock(),
    lifecycle: { isActive: () => true, subscribe: () => () => {} },
    openBrowser: async () => {},
    network: {
      open(url) {
        onOpen(url);
        const body = respond ? Buffer.from(respond(url)).toString('hex') : '';
        exchanges.set(++sequence, { status: respond ? 200 : 400, body, delivered: false, read: false });
        return sequence;
      },
      start(id, read) { exchanges.get(id)!.read = read; },
      take(id) {
        const exchange = exchanges.get(id)!;
        if (!exchange.read) return { value: { status: exchange.status, headers: {}, hasBody: !!exchange.body } };
        if (exchange.delivered) { exchanges.delete(id); return { value: null }; }
        exchange.delivered = true;
        return { value: exchange.body };
      },
      finish() {}, abort(id) { exchanges.delete(id); },
    },
    owner: {
      async isUnlocked() { return true; },
      async readPendingPurge() { return null; },
      async readPurgeRecovery() { return null; },
      async readSession() { return null; },
      async writeSession() { return true; },
      closeForLogout() { return true; },
      async beginPurge() { return true; },
      async finishPurge() { return true; },
      async verifyPurge() { return true; },
      async clearPurge() { return true; },
      reading: { loadPositions: () => [], savePosition: () => true, loadSize: () => undefined, saveSize: () => true },
      cache: { read: async () => null, write: async () => {} },
    },
  };
}

async function until(done: () => boolean) {
  for (let i = 0; i < 100; i++) { if (done()) return; await Bun.sleep(1); }
  throw new Error('Android composition did not reach the expected state');
}

test('the ordinary Android entry and both native bridges have no compile-time test disable switches', async () => {
  const source = (path: string) => Bun.file(new URL(path, import.meta.url)).text();
  const [root, storage, network] = await Promise.all([
    source('./root.android.tsx'),
    source('../../modules/naikan-private-storage/android/src/main/java/expo/modules/naikanstorage/NaikanPrivateStorageModule.kt'),
    source('../../modules/naikan-github-network/android/src/main/java/expo/modules/naikannetwork/NaikanGitHubNetworkModule.kt'),
  ]);
  expect(root.includes('composeAndroidApplication(() =>')).toBe(true);
  expect([/RELEASE_STORAGE_VERIFIED/.test(storage), /RELEASE_NETWORK_VERIFIED/.test(network)]).toEqual([false, false]);
});

test('ordinary Android composition opens GitHub only on an explicit request', async () => {
  const requests: string[] = [];
  const app = composeAndroidApplication(() => bindings(url => requests.push(url)));
  const detach = app.attach();
  const blur = app.controller?.attach();
  try {
    await until(() => app.getSnapshot().state !== 'checking');
    expect(app.getSnapshot().state).toBe('disconnected');
    expect(allowPrivateRoutes(app.getSnapshot().state)).toBe(false);
    expect(app.data.books).toEqual([]);
    expect(requests).toEqual([]);
    await app.controller!.start('Iv1.synthetic');
    expect(requests).toEqual(['https://github.com/login/device/code']);
    expect(allowPrivateRoutes(app.getSnapshot().state)).toBe(false);
  } finally { blur?.(); detach(); }
});

test('a missing native bridge closes the application without a fallback', () => {
  let loaded = false;
  const app = composeAndroidApplication(() => { loaded = true; return {}; });
  expect(loaded).toBe(true);
  expect(app.controller).toBeUndefined();
  expect(allowPrivateRoutes(app.getSnapshot().state)).toBe(false);
  expect(app.data.repositories).toEqual([]);
});

test('the ordinary Android bridge opens one chapter only inside the installation-repository intersection', async () => {
  const requests: string[] = [];
  const sha = (digit: string) => digit.repeat(40);
  const root = '/repos/sample-owner/fixture';
  const chapter = '# Opening\n\nSynthetic chapter text.';
  const config = JSON.stringify({ version: 1, bookshelf: [{ id: 'book', label: 'Sample', shelf: 'fiction',
    editions: [{ id: 'first', label: 'First', chapters: [{ id: 'one', label: 'Opening', path: 'chapter.md' }] }] }] });
  const blob = (path: string, digit: string, text: string) => ({ path, type: 'blob', mode: '100644', sha: sha(digit), size: text.length });
  const ports = bindings(url => requests.push(new URL(url).pathname), url => {
    switch (new URL(url).pathname) {
      case '/login/device/code': return JSON.stringify({ device_code: 'fixture_device', user_code: 'ABCD-EFGH', verification_uri: DEVICE_VERIFICATION_URL, interval: 5, expires_in: 60 });
      case '/login/oauth/access_token': return JSON.stringify({ access_token: 'ghu_first', refresh_token: 'ghr_first', expires_in: 3600, refresh_token_expires_in: 7200, token_type: 'bearer' });
      case '/user': return JSON.stringify({ id: 7 });
      case '/user/installations': return JSON.stringify({ total_count: 2, installations: [
        { id: 9, repository_selection: 'selected', suspended_at: null, target_type: 'User', target_id: 7, account: { id: 7, type: 'User' } },
        { id: 10, repository_selection: 'all', suspended_at: null, target_type: 'User', target_id: 7, account: { id: 7, type: 'User' } },
      ] });
      case '/user/installations/9/repositories': return JSON.stringify({ total_count: 2, repositories: [repo,
        { ...repo, id: 5, name: 'denied', permissions: { pull: false } }] });
      case root: return JSON.stringify(repo);
      case `${root}/branches/main`: return JSON.stringify({ name: 'main', commit: { sha: sha('1'), commit: { tree: { sha: sha('2') } } } });
      case `${root}/git/trees/${sha('2')}`: return JSON.stringify({ sha: sha('2'), truncated: false, tree: [blob('naikan.json', '3', config), blob('chapter.md', '4', chapter)] });
      case `${root}/git/blobs/${sha('3')}`: return config;
      case `${root}/git/blobs/${sha('4')}`: return chapter;
      default: throw new Error('Unexpected path in Android composition test');
    }
  });
  const time = clock();
  const app = composeAndroidApplication(() => ({ ...ports, clock: time }));
  const detach = app.attach();
  const controller = app.controller;
  const blur = controller?.attach();
  try {
    expect(controller).toBeDefined();
    await until(() => app.getSnapshot().state === 'disconnected');
    await controller!.start('Iv1.synthetic');
    expect(controller!.getSnapshot().kind).toBe('waiting');
    time.advance(5000);
    await until(() => app.data.books.length === 1);
    expect(app.data.repositories.map(item => item.label)).toEqual(['fixture']);
    const [book] = app.data.books;
    const [edition] = book.editions;
    const [part] = edition.chapters;
    const read = () => app.data.chapter!(book.id, edition.id, part.id);
    expect(requests).not.toContain(`${root}/git/blobs/${sha('4')}`);
    await until(() => read().status === 'ready');
    expect(read()).toMatchObject({ status: 'ready', value: { blocks: [{ text: 'Opening' }, { text: 'Synthetic chapter text.' }] } });
    expect(requests).not.toContain('/user/installations/10/repositories');
    expect(requests.filter(path => path.startsWith('/repos/')).every(path => path === root || path.startsWith(`${root}/`))).toBe(true);
  } finally { blur?.(); detach(); }
});
