import { expect, test } from 'bun:test';
import { parseConfig } from '../../src/core/config';
import { buildSearchIndex, categoriesFor, createSnapshot, headingEligible, matchGlob, resolveLink, resolvePath, searchIndex, validateReferences, viewFor } from '../../src/core/catalog';

const settings = (value: object = {}) => parseConfig(new TextEncoder().encode(JSON.stringify({ version: 1, ...value }))).config;
const entry = (path: string, type: 'blob' | 'tree' | 'commit' = 'blob', mode = type === 'tree' ? '040000' : type === 'commit' ? '160000' : '100644') => ({ path, type, mode, sha: 'fixture-blob', size: 10 });
const snapshot = createSnapshot({ repositoryId: 7, sha: 'fixture-commit', entries: [
  entry('docs', 'tree'), entry('docs/start.md'), entry('docs/next.md'), entry('docs/soft.md', 'blob', '120000'), entry('docs/Upper.TXT'), entry('docs/image.png'),
  entry('a.csv'), entry('vendor', 'commit'), entry('later', 'tree'), entry('blocked', 'tree'),
], directories: { '': 'complete', docs: 'complete', blocked: 'unavailable' } });

test('glob matching is case sensitive and ** consumes whole path segments', () => {
  for (const path of ['a.md', 'dir/a.md', 'dir/nested/a.md']) expect(matchGlob('**/a.md', path)).toBe(true);
  expect(matchGlob('docs/**/start.*', 'docs/start.md')).toBe(true);
  expect(matchGlob('docs/*', 'docs/nested/start.md')).toBe(false);
  expect(matchGlob('docs/*.txt', 'docs/Upper.TXT')).toBe(false);
  expect(matchGlob('docs/a+b.txt', 'docs/a+b.txt')).toBe(true);
});

test('resolving paths never traverses symlinks, submodules or incomplete branches', () => {
  for (const path of ['docs/soft.md', 'docs/soft.md/child', 'vendor/a', '../a.csv']) expect(resolvePath(snapshot, path).status).toBe('unsafe');
  expect(resolvePath(snapshot, 'docs/no.md').status).toBe('missing');
  expect(resolvePath(snapshot, 'later/no.md').status).toBe('pending');
  expect(resolvePath(snapshot, 'blocked/no.md').status).toBe('unavailable');
  expect(resolvePath(snapshot, 'docs/start.md').status).toBe('found');
});

test('links resolve only in the authorized snapshot, with exact once-decoded fragments', () => {
  const link = (href: string, image = false, allowed = true) => resolveLink({ snapshot, from: 'docs/start.md', href, image, isAllowed: () => allowed });
  expect(link('./next.md#%E6%97%A5%E6%9C%AC')).toMatchObject({ kind: 'internal', path: 'docs/next.md', headingId: '日本', snapshotSha: 'fixture-commit', repositoryId: 7 });
  expect(link('#Exact-ID')).toMatchObject({ kind: 'internal', path: 'docs/start.md', headingId: 'Exact-ID' });
  expect(link('../a.csv').kind).toBe('internal');
  expect(link('image.png', true).kind).toBe('internal');
  expect(link('next.md', true).kind).toBe('blocked');
  expect(link('next.md', false, false).kind).toBe('blocked');
  expect(link('https://example.invalid/doc')).toMatchObject({ kind: 'external-confirmation' });
  for (const href of ['https://example.invalid/doc', 'http://example.invalid', '//example.invalid/a']) expect(link(href, true).kind).toBe('blocked');
  for (const href of ['http://example.invalid', 'file:///a', '//example.invalid/a', '/a.csv', '../%2e%2e/a.csv', 'a%2fb', 'a%5Cb', 'a%2500b', 'soft.md', 'https://a:b@example.invalid', 'https:/example.invalid', 'next.md?', 'next.md#%FF']) expect(link(href).kind).toBe('blocked');
  expect(link('missing.md')).toMatchObject({ kind: 'unresolved', reason: 'missing' });
});

test('categories, views and search exclusions have separate contracts', () => {
  const config = settings({ categories: [{ id: 'ref', label: 'Reference', include: ['**'] }, { id: 'docs', label: 'Docs', include: ['docs/**'] }],
    views: [{ include: ['a.csv'], kind: 'image' }, { include: ['**'], kind: 'table' }], search: { exclude: ['a.csv'] } });
  expect(categoriesFor(config, 'docs/start.md').map(category => category.id)).toEqual(['ref', 'docs']);
  expect(viewFor(config, 'a.csv')).toBe('unsupported');
  expect(viewFor(settings(), 'docs/Upper.TXT')).toBe('text');
  expect(viewFor(settings({ views: [{ include: ['docs/**'], kind: 'text' }] }), 'docs/start.md')).toBe('text');
  expect(resolvePath(snapshot, 'a.csv').status).toBe('found');
  expect(searchIndex(buildSearchIndex(snapshot, config), 'a.csv').hits).toEqual([]);
});

test('each affected work is independently held or rejected and only resolved metadata is indexed', () => {
  const work = (id: string, path: string, shelf = 'fiction') => ({ id, label: id, shelf, editions: [{ id: 'one', label: 'One', chapters: [{ id: 'intro', label: 'Intro', path }] }] });
  const config = settings({ bookshelf: [work('yes','docs/start.md'), work('later','later/some.md'), work('nope','blocked/some.md'),
    work('broken','docs/soft.md'), work('table','a.csv'), work('other','docs/next.md','technical')], search: { metadata: ['docs/start.md','docs/soft.md','later/a.md','a.csv'].map(path => ({ path, title: 'Fixture' })) } });
  const checked = validateReferences(snapshot, config);
  expect(checked.bookshelf.fiction.map(item => item.status)).toEqual(['available', 'pending', 'unavailable', 'invalid', 'invalid']);
  expect(checked.bookshelf.technical.map(item => item.status)).toEqual(['available']);
  expect(checked.metadata.map(item => item.path)).toEqual(['docs/start.md', 'a.csv']);
});

test('search ranks fields, does not index body content, reports partial scope, and carries heading IDs', () => {
  const config = settings({ categories: [{ id: 'learn', label: 'Tutorial', include: ['docs/**'] }], search: { headings: ['docs/**'],
    metadata: [{ path: 'docs/start.md', title: 'Ｇuide', tags: ['日本語 入門'] }, { path: 'docs/next.md', title: 'Guide part' }] } });
  expect(headingEligible(settings(), 'docs/start.md', 'batch')).toBe(false);
  expect(headingEligible(settings(), 'docs/start.md', 'visited')).toBe(true);
  expect(headingEligible(settings({ search: { headings: [] } }), 'docs/start.md', 'visited')).toBe(false);
  const index = buildSearchIndex(snapshot, config, { headings: new Map([['docs/start.md', { source: 'batch', snapshotSha: snapshot.sha, blobSha: 'fixture-blob', headings: [{ id: '日本語', text: '日本語' }] }]]) });
  expect(searchIndex(index, '').status).toBe('empty-query');
  expect(searchIndex(index, 'GUIDE').hits.map(hit => hit.path)).toEqual(['docs/start.md', 'docs/next.md']);
  expect(searchIndex(index, '日本語 入門', { category: 'learn' }).hits.map(hit => hit.path)).toEqual(['docs/start.md']);
  expect(searchIndex(index, '日本語', { kind: 'heading' }).hits[0]).toMatchObject({ path: 'docs/start.md', headingId: '日本語' });
  expect(searchIndex(index, 'Tutorial', { repositoryId: 99 }).hits).toEqual([]);
  expect(searchIndex(index, 'unindexed body')).toMatchObject({ status: 'no-match', coverage: 'partial' });
  expect(searchIndex(buildSearchIndex(snapshot, config, { maxItems: 1 }), 'x').reasons).toContain('index-limit');
});

test('search drops cached headings from stale content or snapshots and uses filtered repository coverage', () => {
  const config = settings({ search: { headings: ['docs/**'] } });
  for (const identity of [{ snapshotSha: 'older', blobSha: 'fixture-blob' }, { snapshotSha: snapshot.sha, blobSha: 'older' }]) {
    const headings = new Map([['docs/start.md', { source: 'batch' as const, ...identity, headings: [{ id: 'stale', text: 'Stale' }] }]]);
    expect(searchIndex(buildSearchIndex(snapshot, config, { headings }), 'stale').hits).toEqual([]);
  }
  const other = createSnapshot({ repositoryId: 8, sha: 'fixture-commit', entries: [entry('other.md')], directories: { '': 'complete' } });
  expect(searchIndex([buildSearchIndex(snapshot, config), buildSearchIndex(other, settings())], 'other', { repositoryId: 8 }).coverage).toBe('complete');
});

test('search reports index cap at exactly the configured limit', () => {
  const simple = createSnapshot({ repositoryId: 7, sha: 'fixture-commit', entries: [entry('one.md')], directories: { '': 'complete' } });
  expect(searchIndex(buildSearchIndex(simple, settings(), { maxItems: 1 }), 'one').reasons).toContain('index-limit');
});

test('search gives a stable rank across repositories without changing kind when a view changes', () => {
  const source = (repositoryId: number) => createSnapshot({ repositoryId, sha: 'fixture-commit', entries: [entry('a.md')], directories: { '': 'complete' } });
  const indexes = [buildSearchIndex(source(8), settings()), buildSearchIndex(source(7), settings({ views: [{ include: ['**'], kind: 'text' }] }))];
  expect(searchIndex(indexes, 'a', { kind: 'markdown' }).hits.map(hit => hit.repositoryId)).toEqual([7, 8]);
});
