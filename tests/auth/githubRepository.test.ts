import {expect, test} from 'bun:test';
import {GitHubRepositorySource, type RepositoryContentCache} from '../../src/core/githubRepository';
import type {GitHubFetch} from '../../src/core/githubTransport';
import {createAndroidContentCache} from '../../src/platform/androidContentCache';
import {fixture, inventory, repo} from './sessionFixtures';
import {deferred, json} from './helpers';

const root = '1'.repeat(40), commit = '2'.repeat(40), child = '3'.repeat(40), file = '4'.repeat(40);
const dir = {path: 'docs', mode: '040000', type: 'tree', sha: child};
const markdown = {path: 'start.md', mode: '100644', type: 'blob', sha: file, size: 2};
const symlink = {path: 'alias.md', mode: '120000', type: 'blob', sha: file, size: 2};
function synthetic(rest?: GitHubFetch): GitHubFetch {
  return async (url, req) => {
    const info = inventory(url);
    if (info) return info;
    if (url.endsWith('/fixture')) return json(repo);
    if (url.endsWith('/branches/main')) return json({name: 'main', commit: {sha: commit, commit: {tree: {sha: root}}}});
    if (rest) return rest(url, req);
    throw new Error('unexpected route');
  };
}

test('pins, lists and reads an explicitly authorized SHA-256 repository', async () => {
  const head = 'a'.repeat(64), tree = 'b'.repeat(64), blob = 'c'.repeat(64);
  const {session} = await fixture(async url => {
    const info = inventory(url);
    if (info) return info;
    if (url.endsWith('/fixture')) return json(repo);
    if (url.endsWith('/branches/main')) return json({name:'main', commit:{sha:head,commit:{tree:{sha:tree}}}});
    if (url.endsWith(`/git/trees/${tree}`)) return json({sha:tree,truncated:false,tree:[{...markdown,sha:blob}]});
    if (url.endsWith(`/git/blobs/${blob}`)) return new Response('ok');
    throw new Error('unexpected route');
  });
  const source = new GitHubRepositorySource(session);
  const snapshot = await source.resolve(4);
  expect(snapshot).toMatchObject({commitSha:head,treeSha:tree});
  await source.tree(snapshot);
  expect(await source.blob(snapshot, 'start.md')).toEqual(new TextEncoder().encode('ok'));
});

test('pins tree SHA, falls back from truncated recursion, marks an oversized child without hiding its siblings', async () => {
  const {session} = await fixture(synthetic(async url => {
    if (url.endsWith('?recursive=1')) return json({sha: root, truncated: true, tree: [markdown]});
    if (url.endsWith(root)) return json({sha: root, truncated: false, tree: [dir, markdown]});
    return json({sha: child, truncated: true, tree: []});
  }));
  const source = new GitHubRepositorySource(session);
  const snapshot = await source.resolve(4);
  expect(snapshot).toMatchObject({commitSha: commit, treeSha: root});
  const tree = await source.tree(snapshot, undefined, {recursive: true});
  expect(tree).toMatchObject({kind: 'ready', recursive: false});
  if (tree.kind !== 'ready') throw new Error('expected ready');
  expect(tree.entries.map(x => x.path)).toEqual(['docs', 'start.md']);
  expect(await source.tree(snapshot, 'docs')).toEqual({kind: 'limit'});
});

test('raw blob honours byte and type checks and accepts 304 only for scoped cache', async () => {
  let blobs = 0;
  const {session} = await fixture(synthetic(async (url, req) => {
    if (url.endsWith(root)) return json({sha: root, truncated: false, tree: [markdown, symlink]});
    blobs++;
    expect(req.headers.Accept).toBe('application/vnd.github.raw+json');
    return req.headers['If-None-Match'] === '"fixture"' ? new Response(null, {status: 304}) : new Response('ok', {headers: {ETag: '"fixture"'}});
  }));
  const records = new Map<string, Awaited<ReturnType<RepositoryContentCache['read']>>>();
  const cache: RepositoryContentCache = {
    async read(key, access) { access.assert(); return records.get(key) ?? null; },
    async write(key, entry, access) { access.assert(); records.set(key, entry); },
  };
  const source = new GitHubRepositorySource(session, cache);
  const snapshot = await source.resolve(4);
  await source.tree(snapshot);
  await expect(source.blob(snapshot, 'alias.md')).rejects.toMatchObject({code: 'unsupported'});
  await expect(source.blob(snapshot, 'unknown.md')).rejects.toMatchObject({code: 'denied'});
  expect(blobs).toBe(0);
  expect(new TextDecoder().decode(await source.blob(snapshot, 'start.md'))).toBe('ok');
  expect(new TextDecoder().decode(await source.blob(snapshot, 'start.md'))).toBe('ok');
  expect(blobs).toBe(2);
});

test('old slug reuse by another numeric ID closes the old snapshot before blob or cache reads', async () => {
  let same = true;
  let blobCalls = 0;
  let cacheReads = 0;
  const {session} = await fixture(async (url, req) => {
    if (url.endsWith('/fixture') && !same) return json({...repo, id: 99});
    return synthetic(async treeUrl => {
      if (treeUrl.endsWith(root)) return json({sha: root, truncated: false, tree: [markdown]});
      blobCalls++;
      return new Response('ok');
    })(url, req);
  });
  const source = new GitHubRepositorySource(session, {async read() { cacheReads++; return null; }, async write() {}});
  const snapshot = await source.resolve(4);
  await source.tree(snapshot);
  same = false;
  await expect(source.blob(snapshot, 'start.md')).rejects.toMatchObject({code: 'identity'});
  expect(blobCalls).toBe(0);
  expect(cacheReads).toBe(0);
});

test('aborted old blob cannot publish or write after logout and purge', async () => {
  const late = deferred<Response>();
  const entered = deferred<void>();
  let writes = 0;
  const {session} = await fixture(synthetic(async url => {
    if (url.endsWith(root)) return json({sha: root, truncated: false, tree: [markdown]});
    entered.resolve();
    return late.promise;
  }));
  const source = new GitHubRepositorySource(session, {async read() { return null; }, async write() { writes++; }});
  const snapshot = await source.resolve(4);
  await source.tree(snapshot);
  const read = source.blob(snapshot, 'start.md').catch(e => e);
  await entered.promise;
  await session.logout();
  late.resolve(new Response('ok', {headers: {ETag: '"fixture"'}}));
  expect(await read).toBeInstanceOf(Error);
  expect(writes).toBe(0);
});

test('confirmed repository exclusion cancels Android cache before waiting for its serialized write', async () => {
  let visible = true;
  let write = false;
  let next = 0;
  const cancelled: number[] = [];
  const writeStarted = deferred<void>();
  const {session, store} = await fixture(async (url, req) => inventory(url, visible ? [repo] : []) ??
    synthetic(async treeUrl => treeUrl.endsWith(root) ? json({sha: root, truncated: false, tree: [markdown]}) :
      new Response('ok', {headers: {ETag: '"fixture"'}}))(url, req));
  const source = new GitHubRepositorySource(session, createAndroidContentCache({
    reserveCache(account, repository, pinned, blob, generation, deadline, size, tag) {
      expect([account, repository, pinned, blob, generation, size]).toEqual([7, 4, commit, file, 1, 2]);
      expect(deadline).toBeGreaterThan(0);
      write = tag !== null;
      return ++next;
    },
    appendCache: (_ticket, wire) => wire === '~6f6b',
    startCache() { if (write) writeStarted.resolve(); return true; },
    cacheResult: () => write ? null : false,
    takeCache() { throw new Error('No read delivery expected'); },
    cancelCache: id => { cancelled.push(id); },
  }));
  const snapshot = await source.resolve(4);
  await source.tree(snapshot);
  const reading = source.blob(snapshot, 'start.md').catch(error => error);
  await writeStarted.promise;
  visible = false;
  await session.recheck();
  expect(await reading).toMatchObject({code: 'locked'});
  expect(cancelled).toEqual([1, 2]);
  expect(store.events).toContain('purge:4');
  expect(session.status).toBe('empty');
});
