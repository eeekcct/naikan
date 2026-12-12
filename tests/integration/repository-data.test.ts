import { expect, test } from 'bun:test';
import type { RepositorySnapshot, TreeEntry, TreeResult } from '../../src/core/githubRepository';
import { GitHubError } from '../../src/core/githubTransport';
import type { RepositoryAccess, SessionStatus } from '../../src/core/session';
import { createRepositoryData } from '../../src/integration/repository-data';
import type { ReadingPersistence, SavedPosition } from '../../src/integration/reading-persistence';
import type { Result } from '../../src/ui/port';
import { resolveReaderContent, selectReadingChapter } from '../../src/ui/reading';

const text = (value: string) => new TextEncoder().encode(value);
const folder = (path: string): TreeEntry => ({ path, type: 'tree', mode: '040000', sha: '3'.repeat(40) });
const file = (path: string, value = ''): TreeEntry => ({ path, type: 'blob', mode: '100644', sha: '4'.repeat(40), size: text(value).length });
const ready = <T>(result: Result<T>): T => {
  if (!('value' in result)) throw new Error(`Expected a value, got ${result.status}`);
  return result.value;
};
async function settled<T>(read: () => T, predicate: (value: T) => boolean): Promise<T> {
  for (let i = 0; i < 100; i++) {
    const value = read();
    if (predicate(value)) return value;
    await Bun.sleep(1);
  }
  throw new Error('Condition did not settle');
}

function fixture(options: {
  nested?: Readonly<Record<string, readonly TreeEntry[]>>;
  contents?: Readonly<Record<string, string>>;
  head?: () => string;
  recheck?: () => Promise<void>;
  read?: (path: string, snapshot: RepositorySnapshot) => Promise<Uint8Array>;
  root?: (repo: number, snapshot: RepositorySnapshot) => TreeResult;
} = {}) {
  const repos = [11, 12].map(id => ({ id, owner: 'synthetic', name: `sample-${id}`, defaultBranch: 'main' }));
  let status: SessionStatus = 'authorized';
  let lease = new AbortController();
  let generation = 1;
  const calls: string[] = [];
  let changes = 0;
  const data = createRepositoryData({
    session: {
      get status() { return status; },
      list: () => status === 'authorized' ? repos : [],
      access(id): RepositoryAccess {
        const repository = repos.find(repo => repo.id === id);
        if (!repository || status !== 'authorized') throw new GitHubError('locked');
        const signal = lease.signal;
        return { repository, accountId: generation, sessionGeneration: generation, tokenGeneration: 1, expiresAt: 4321, signal,
          assert() { if (signal.aborted || status !== 'authorized') throw new GitHubError('locked'); } };
      },
      async recheck() { await options.recheck?.(); },
    },
    source: {
      async resolve(repositoryId): Promise<RepositorySnapshot> {
        calls.push(`resolve:${repositoryId}`);
        return { repositoryId, commitSha: options.head?.() ?? '1'.repeat(40), treeSha: '2'.repeat(40) };
      },
      async tree(snapshot, path = ''): Promise<TreeResult> {
        calls.push(`tree:${snapshot.repositoryId}:${path}`);
        if (!path && options.root) return options.root(snapshot.repositoryId, snapshot);
        return { kind: 'ready', recursive: false, entries: options.nested?.[path] ?? [] };
      },
      async blob(snapshot, path) {
        calls.push(`blob:${snapshot.repositoryId}:${path}`);
        if (options.read) return options.read(path, snapshot);
        if (options.contents && Object.hasOwn(options.contents, path)) return text(options.contents[path]);
        throw new GitHubError('invalid-response');
      },
    },
    invalidate() { changes++; },
  });
  data.sync();
  return { data, calls, changes: () => changes,
    revoke() { status = 'locked'; lease.abort(); },
    reconnect() { status = 'authorized'; generation++; lease = new AbortController(); data.sync(); } };
}

test('a shallow tree stays partial and opens only the authorized folder ID', async () => {
  const { data, calls, changes } = fixture({ nested: {
    '': [folder('docs')], docs: [file('docs/start.md', '# Hello')],
  } });
  const [first, second] = data.repositories;
  expect(first.id).not.toContain('sample');
  const root = ready(await settled(() => data.browse(first.id), value => value.status !== 'loading'));
  expect(data.index).toBe('partial');
  const [docs] = root.entries;
  expect(data.browse(second.id, docs.id)).toEqual({ status: 'missing' });
  expect(data.browse(first.id, 'docs')).toEqual({ status: 'missing' });
  expect(data.document(docs.id)).toEqual({ status: 'missing' });
  expect(calls.filter(call => call.startsWith('blob:'))).toEqual([]);
  expect(data.browse(first.id, docs.id)).toEqual({ status: 'loading' });
  const contents = ready(await settled(() => data.browse(first.id, docs.id), value => value.status !== 'loading'));
  expect(contents.entries.map(entry => entry.path)).toEqual(['docs/start.md']);
  expect(calls.filter(call => call.endsWith(':docs'))).toEqual(['tree:11:docs']);
  expect(changes()).toBeGreaterThan(0);
});

test('search uses core metadata and exclusions without fetching blobs from queries', async () => {
  const config = JSON.stringify({ version: 1,
    categories: [{ id: 'reference', label: '参考資料', include: ['**'] }, { id: 'intro', label: '入門', include: ['guide.md'] }],
    views: [{ include: ['guide.md'], kind: 'text' }],
    search: { exclude: ['excluded.md'], metadata: [{ path: 'guide.md', title: '導入', tags: ['ＡＰＩ'] }] },
  });
  const { data, calls } = fixture({ nested: { '': [file('guide.md'), file('excluded.md'), file('naikan.json', config)] },
    contents: { 'naikan.json': config } });
  const [repo, other] = data.repositories;
  const dir = ready(await settled(() => data.browse(repo.id), value => value.status !== 'loading'));
  await settled(() => data.browse(other.id), value => value.status !== 'loading');
  const [hit] = data.search('api 導入', { repo: repo.id, category: '入門', kind: 'markdown' });
  expect(data.categories).toEqual(['参考資料', '入門']);
  const item = dir.entries.find(entry => entry.path === 'guide.md');
  expect(item?.kind).toBe('text');
  expect(hit).toMatchObject({ label: '導入', category: '入門', kind: 'markdown', id: item?.id });
  expect(data.search('excluded', {})).toEqual([]);
  expect(data.search('guide', { repo: '11' })).toEqual([]);
  expect(data.search('guide', { kind: 'table' })).toEqual([]);
  expect(calls.filter(call => call.startsWith('blob:'))).toEqual(['blob:11:naikan.json', 'blob:12:naikan.json']);
});

test('opening Markdown once renders safe text and indexes the core heading anchor', async () => {
  const source = '# ＡＰＩ\n\n[Read](https://example.invalid) ![Alt](https://example.invalid/track) <script>\n\n```sh\nplain\n```';
  const { data, calls } = fixture({ nested: { '': [file('guide.md', source)] }, contents: { 'guide.md': source } });
  const [repo] = data.repositories;
  const [item] = ready(await settled(() => data.browse(repo.id), value => value.status !== 'loading')).entries;
  expect(data.search('api', {})).toEqual([]);
  expect(data.document(item.id)).toEqual({ status: 'loading' });
  expect(data.document(item.id)).toEqual({ status: 'loading' });
  const { preview } = ready(await settled(() => data.document(item.id), value => value.status !== 'loading'));
  expect(preview).toMatchObject({ kind: 'markdown', blocks: [
    { id: 'api', role: 'heading', text: 'ＡＰＩ' }, { role: 'paragraph', text: 'Read Alt ' }, { role: 'code', text: 'plain' },
  ] });
  expect(data.search('api', { repo: repo.id, kind: 'markdown' })).toMatchObject([{ id: item.id, heading: 'ＡＰＩ', anchor: 'api' }]);
  expect(calls.filter(call => call === 'blob:11:guide.md')).toHaveLength(1);
});

test('table and text models preserve cells and paragraphs and reject unsafe formats', async () => {
  const contents = { 'table.csv': 'name,note\r\nA,"quoted, cell"\r\nB', 'memo.txt': 'one\nline\n\ntwo', 'bad.tsv': 'a\t"broken',
    'large.txt': '', 'alias.md': '', 'package.zip': '', 'empty.md': '' };
  const { data, calls } = fixture({ nested: { '': Object.entries(contents).map(([path, value]) =>
    ({ ...file(path, value), ...(path === 'alias.md' ? { mode: '120000' } : {}) })) },
    read: async path => { if (path === 'large.txt') throw new GitHubError('limit'); return text(contents[path as keyof typeof contents]); } });
  const [repo] = data.repositories;
  const dir = ready(await settled(() => data.browse(repo.id), value => value.status !== 'loading'));
  const open = async (path: string) => {
    const item = dir.entries.find(entry => entry.path === path)!;
    return settled(() => data.document(item.id), value => value.status !== 'loading');
  };
  expect(ready(await open('table.csv')).preview).toEqual({ kind: 'table', columns: ['name', 'note'], rows: [['A', 'quoted, cell'], ['B', '']] });
  expect(ready(await open('memo.txt')).preview).toMatchObject({ kind: 'text', blocks: [{ text: 'one\nline' }, { text: 'two' }] });
  expect(await open('bad.tsv')).toEqual({ status: 'invalid' });
  expect(await open('empty.md')).toEqual({ status: 'empty' });
  expect(await open('large.txt')).toEqual({ status: 'limit' });
  expect(await open('alias.md')).toEqual({ status: 'unsupported' });
  expect(await open('package.zip')).toEqual({ status: 'unsupported' });
  expect(calls.some(call => /blob:.*(?:alias|package)/.test(call))).toBe(false);
  expect(data.document('memo.txt')).toEqual({ status: 'missing' });
});

test('available configured works materialize without fetching chapters; chapter and heading dispatch share content', async () => {
  const work = (id: string, path: string) => ({ id, label: id, shelf: 'fiction',
    editions: [{ id: 'v1', label: 'First', chapters: [{ id: 'one', label: 'Start', path }] }] });
  const config = JSON.stringify({ version: 1, bookshelf: [work('sample', 'docs/start.md'), work('unsafe', 'alias.md')] });
  const chapter = '# Opening\n\nFirst paragraph.';
  const { data, calls } = fixture({ root: () => ({ kind: 'ready', recursive: true, entries: [
    file('naikan.json', config), folder('docs'), file('docs/start.md', chapter), { ...file('alias.md'), mode: '120000' },
  ] }), contents: { 'naikan.json': config, 'docs/start.md': chapter } });
  const [repo, other] = data.repositories;
  await settled(() => data.browse(other.id), value => value.status !== 'loading');
  const [first, second] = data.books;
  expect(data.books.map(book => book.title)).toEqual(['sample', 'sample']);
  expect(calls.filter(call => call.includes('start.md'))).toEqual([]);
  const [edition] = first.editions;
  const [part] = edition.chapters;
  expect(data.chapter(second.id, edition.id, part.id)).toEqual({ status: 'missing' });
  expect(data.chapter(first.id, edition.id, part.id)).toEqual({ status: 'loading' });
  const loaded = ready(await settled(() => data.chapter(first.id, edition.id, part.id), value => value.status !== 'loading'));
  expect(loaded.blocks[0]).toEqual({ id: 'opening', role: 'heading', text: 'Opening' });
  expect(data.search('opening', { repo: repo.id })[0].reading).toEqual({ book: first.id, edition: edition.id, chapter: part.id, anchor: 'opening' });
  expect(calls.filter(call => call.includes('start.md'))).toEqual(['blob:11:docs/start.md']);
});

test('a revoked lease drops the old ID and rejects late content even after reconnect', async () => {
  let finish!: (bytes: Uint8Array) => void;
  const pending = new Promise<Uint8Array>(resolve => { finish = resolve; });
  const { data, calls, revoke, reconnect } = fixture({ nested: { '': [file('private.md')] }, read: () => pending });
  const [repo] = data.repositories;
  const [item] = ready(await settled(() => data.browse(repo.id), value => value.status !== 'loading')).entries;
  expect(data.document(item.id)).toEqual({ status: 'loading' });
  await settled(() => calls.includes('blob:11:private.md'), Boolean);
  revoke();
  expect(data.repositories).toEqual([]);
  expect(data.search('private', {})).toEqual([]);
  expect(data.document(item.id)).toEqual({ status: 'locked' });
  reconnect();
  const [next] = data.repositories;
  finish(text('# Late heading'));
  await settled(() => data.browse(next.id), value => value.status !== 'loading');
  expect(next.id).not.toEqual(repo.id);
  expect(data.browse(repo.id)).toEqual({ status: 'missing' });
  expect(data.document(item.id)).toEqual({ status: 'missing' });
  expect(data.search('late heading', {})).toEqual([]);
});

test('reading progress uses the authorized scope even when repositories share config IDs', async () => {
  const config = JSON.stringify({ version: 1, bookshelf: [{ id: 'work', label: 'Sample', shelf: 'fiction',
    editions: [{ id: 'first', label: 'First', chapters: [{ id: 'start', label: 'Start', path: 'fixture.md' }] }] }] });
  const contents = { 'naikan.json': config, 'fixture.md': '# Opening\n\nSynthetic paragraph' };
  const { data, calls, revoke, reconnect } = fixture({ nested: { '': Object.entries(contents).map(([path, value]) => file(path, value)) }, contents });
  const identity = { workId: 'work', editionId: 'first', chapterId: 'start', anchor: 'opening' };
  const opening: SavedPosition = { ...identity, order: 1 };
  const scopes: string[] = [];
  const writes: unknown[] = [];
  const sizeWrites: unknown[] = [];
  let stored = opening;
  let durable = false;
  const backing: ReadingPersistence = {
    loadSize: () => undefined,
    saveSize(account, size, permit?: RepositoryAccess) {
      sizeWrites.push([account, size, permit?.repository.id, permit?.tokenGeneration, permit?.expiresAt]);
      return true;
    },
    loadPositions({ accountId, repositoryId }) {
      scopes.push(`${accountId}/${repositoryId}`);
      return accountId === 1 && repositoryId === 12 ? [stored] : [];
    },
    savePosition(scope, pos, permit?: RepositoryAccess) {
      if (!durable) throw new Error('synthetic write failure');
      writes.push([scope, pos, permit?.repository.id, permit?.tokenGeneration, permit?.expiresAt]);
      return true;
    },
  };
  const store = data.readingStore(backing, () => true);
  const [first, second] = await settled(() => data.books, books => books.length === 2);
  const target = { book: second.id, edition: second.editions[0].id, chapter: second.editions[0].chapters[0].id, anchor: 'opening' };
  expect(store.load().positions).toEqual([target]);
  expect(scopes).toEqual(['1/11', '1/12']);
  expect(selectReadingChapter(second, {}, [target]).status).toBe('ready');
  expect(calls.some(call => call.endsWith(':fixture.md'))).toBe(false);
  expect(store.savePosition(target)).toBe(false); // No chapter body has authorized this anchor yet.
  const read = () => resolveReaderContent(second, {}, store.load().positions, data.chapter);
  await settled(read, value => value.status === 'ready');
  expect(store.savePosition(target)).toBe(false); // Backing rejected the write.
  durable = true;
  expect(store.savePosition({ ...target, book: first.id })).toBe(false);
  expect(store.savePosition({ ...target, anchor: 'not-a-block' })).toBe(false);
  expect(store.savePosition(target)).toBe(true);
  store.saveSize(26);
  expect(writes).toEqual([[{ accountId: 1, repositoryId: 12 }, identity, 12, 1, 4321]]);
  expect(sizeWrites).toEqual([[1, 26, 11, 1, 4321]]);

  stored = { ...opening, anchor: 'removed-heading' };
  expect(read()).toMatchObject({ status: 'ready', target, notice: 'anchor-missing' });
  stored = { ...opening, chapterId: 'removed-chapter' };
  expect(read().status).toBe('chapter-missing');
  stored = { ...opening, editionId: 'removed-edition' };
  expect(read().status).toBe('edition-missing');
  stored = { ...opening, editionId: 'untrusted/path' };
  expect(store.load().positions).toEqual([]);

  const readCount = scopes.length;
  revoke();
  expect(store.load().positions).toEqual([]);
  expect(scopes).toHaveLength(readCount);
  reconnect();
  await settled(() => data.books, books => books.length === 2);
  expect(store.load().positions).toEqual([]);
  expect(scopes.slice(readCount)).toEqual(['2/11', '2/12']);
  expect(store.savePosition(target)).toBe(false);
  expect(writes).toHaveLength(1);
});

test('a limited folder stays distinct from empty and retry reopens transient document failure', async () => {
  let attempts = 0;
  const { data } = fixture({ nested: { '': [file('note.txt', 'Available')] },
    root: repo => repo === 12 ? { kind: 'limit' } : { kind: 'ready', recursive: false, entries: [file('note.txt', 'Available')] },
    read: async () => { if (++attempts === 1) throw new GitHubError('offline'); return text('Available'); },
  });
  const [repo, truncated] = data.repositories;
  const [note] = ready(await settled(() => data.browse(repo.id), value => value.status !== 'loading')).entries;
  expect(await settled(() => data.browse(truncated.id), value => value.status !== 'loading')).toEqual({ status: 'limit' });
  expect(data.index).toBe('partial');
  expect(await settled(() => data.document(note.id), value => value.status !== 'loading')).toEqual({ status: 'failed' });
  data.retry();
  await settled(() => data.document(note.id), value => value.status === 'ready');
  expect(attempts).toBe(2);
});

test('manual retry resolves the head and publishes the new tree, config and index together', async () => {
  const oldHead = '1'.repeat(40);
  const newHead = '2'.repeat(40);
  let head = oldHead;
  const config = (label: string) => JSON.stringify({ version: 1, categories: [{ id: 'all', label, include: ['**'] }] });
  const pendingConfig = Promise.withResolvers<Uint8Array>();
  const { data, calls } = fixture({ head: () => head,
    root: (repo, snapshot) => ({ kind: 'ready', recursive: true, entries: repo !== 11 ? [] :
      [file('naikan.json'), file(snapshot.commitSha === oldHead ? 'old-guide.md' : 'new-guide.md')] }),
    read: async (_path, snapshot) => snapshot.commitSha === oldHead ? text(config('Old')) : pendingConfig.promise,
  });
  const [repo] = data.repositories;
  ready(await settled(() => data.browse(repo.id), value => value.status !== 'loading'));
  expect(data.categories).toEqual(['Old']);
  head = newHead;
  data.retry();
  await settled(() => calls.filter(call => call === 'blob:11:naikan.json').length, count => count === 2);
  expect(ready(data.browse(repo.id)).entries.map(entry => entry.path)).toContain('old-guide.md');
  expect(data.categories).toEqual(['Old']);
  expect(data.search('new-guide', {})).toEqual([]);
  pendingConfig.resolve(text(config('New')));
  await settled(() => data.categories.includes('New'), Boolean);
  expect(ready(data.browse(repo.id)).entries.map(entry => entry.path)).toContain('new-guide.md');
  expect(data.categories).toEqual(['New']);
  expect(data.search('old-guide', {})).toEqual([]);
  expect(data.search('new-guide', {})).toMatchObject([{ path: 'new-guide.md', category: 'New' }]);
});

test('a delayed old blob cannot block or populate the refreshed document and headings', async () => {
  const oldHead = '1'.repeat(40);
  let head = oldHead;
  const oldBlob = Promise.withResolvers<Uint8Array>();
  const { data, calls } = fixture({ head: () => head,
    root: (repo, snapshot) => ({ kind: 'ready', recursive: true, entries: repo !== 11 ? [] :
      [file('guide.md'), ...(snapshot.commitSha === oldHead ? [] : [file('new-marker.md')])] }),
    read: async (_path, snapshot) => snapshot.commitSha === oldHead ? oldBlob.promise : text('# Fresh heading'),
  });
  const [repo] = data.repositories;
  const [item] = ready(await settled(() => data.browse(repo.id), value => value.status !== 'loading')).entries;
  expect(data.document(item.id)).toEqual({ status: 'loading' });
  await settled(() => calls.includes('blob:11:guide.md'), Boolean);
  head = '2'.repeat(40);
  data.retry();
  await settled(() => data.search('new-marker', {}).length, count => count === 1);
  const loaded = ready(await settled(() => data.document(item.id), value => value.status !== 'loading'));
  expect(loaded.preview).toMatchObject({ blocks: [{ text: 'Fresh heading' }] });

  oldBlob.resolve(text('# Stale heading'));
  await Bun.sleep(0); // Let the old request's continuation run before asserting.
  expect(data.search('stale heading', {})).toEqual([]);
  expect(data.search('fresh heading', {})).toMatchObject([{ id: item.id, anchor: 'fresh-heading' }]);
  expect(data.document(item.id)).toMatchObject({ value: loaded });
});

test('manual retry waits for auth and cannot publish a snapshot after lease revocation', async () => {
  const oldHead = '1'.repeat(40);
  let head = oldHead;
  const recheck = Promise.withResolvers<void>();
  const config = Promise.withResolvers<Uint8Array>();
  const { data, calls, revoke } = fixture({ head: () => head, recheck: () => recheck.promise,
    root: (repo, snapshot) => ({ kind: 'ready', recursive: true, entries: repo !== 11 ? [] :
      snapshot.commitSha === oldHead ? [file('old.md')] : [file('naikan.json'), file('new.md')] }),
    read: () => config.promise,
  });
  const [repo] = data.repositories;
  await settled(() => data.browse(repo.id), value => value.status === 'ready');
  head = '2'.repeat(40);
  data.retry();
  await Bun.sleep(0);
  expect(calls.filter(call => call === 'resolve:11')).toHaveLength(1);
  recheck.resolve();
  await settled(() => calls.includes('blob:11:naikan.json'), Boolean);
  revoke();
  config.resolve(text('{"version":1}'));
  await Bun.sleep(0);
  expect(data.access).toBe('locked');
  expect(data.repositories).toEqual([]);
  expect(data.browse(repo.id)).toEqual({ status: 'locked' });
  expect(data.search('new', {})).toEqual([]);
});

test('a superseded manual retry cannot overwrite a newer snapshot', async () => {
  const first = '1'.repeat(40);
  const second = '2'.repeat(40);
  const third = '3'.repeat(40);
  let head = first;
  const intermediateConfig = Promise.withResolvers<Uint8Array>();
  const { data, calls } = fixture({ head: () => head,
    root: (repo, snapshot) => ({ kind: 'ready', recursive: true, entries: repo !== 11 ? [] :
      snapshot.commitSha === second ? [file('naikan.json'), file('intermediate.md')] :
        [file(snapshot.commitSha === first ? 'initial.md' : 'latest.md')] }),
    read: () => intermediateConfig.promise,
  });
  const [repo] = data.repositories;
  await settled(() => data.browse(repo.id), value => value.status === 'ready');
  head = second;
  data.retry();
  await settled(() => calls.includes('blob:11:naikan.json'), Boolean);
  head = third;
  data.retry();
  await settled(() => data.search('latest', {}).length, count => count === 1);
  intermediateConfig.resolve(text('{"version":1}'));
  await Bun.sleep(0);
  expect(ready(data.browse(repo.id)).entries.map(entry => entry.path)).toEqual(['latest.md']);
  expect(data.search('intermediate', {})).toEqual([]);
});
