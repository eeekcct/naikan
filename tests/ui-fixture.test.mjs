import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fixtureProvider } from '../src/ui/fixture.ts';
import { resolveReadingTarget, withPosition, readProgress } from '../src/ui/reading.ts';

test('fixture search matches Japanese headings and normalizes width without altering labels', () => {
  const result = fixtureProvider.search('  ＡＰＩ  索引 ', {});
  assert.equal(result.length, 1);
  assert.equal(result[0].heading, 'API と索引');
  assert.equal(result[0].anchor, 'api-index');
  assert.equal(fixtureProvider.search('  ', {}).length, 0);
  assert.equal(fixtureProvider.search('索引', { kind: 'table' }).length, 0);
});

test('the tree resolves folders separately and search can exclude a browsable file', () => {
  assert.equal(fixtureProvider.browse('sample-library', 'notes').status, 'ready');
  assert.equal(fixtureProvider.browse('sample-library', 'empty').status, 'empty');
  assert.equal(fixtureProvider.search('観測一覧', {}).length, 0);
  assert.equal(fixtureProvider.document('samples').status, 'ready');
});

test('reader resumes the last edition and respects an explicit heading', () => {
  const book = fixtureProvider.books.find((item) => item.id === 'lighthouse');
  const a = { book: 'lighthouse', edition: 'original', chapter: 'arrival', anchor: 'arrival-2' };
  const b = { book: 'lighthouse', edition: 'revised', chapter: 'arrivals', anchor: 'window' };
  const positions = withPosition(withPosition([], a), b);
  assert.deepEqual(resolveReadingTarget(book, {}, positions).target, b);
  assert.deepEqual(resolveReadingTarget(book, { ...a, anchor: 'door' }, positions).target, { ...a, anchor: 'door' });
  assert.equal(resolveReadingTarget(book, { edition: 'gone' }, positions).status, 'edition-missing');
  assert.equal(resolveReadingTarget(book, { edition: 'original', chapter: 'gone' }, positions).status, 'chapter-missing');
  assert.equal(resolveReadingTarget(book, { ...a, anchor: 'gone' }, positions).notice, 'anchor-missing');
});

test('stored demo progress survives serialization, ignores bad records and keeps each edition', () => {
  const a = { book: 'lighthouse', edition: 'original', chapter: 'arrival', anchor: 'door' };
  const b = { ...a, edition: 'revised' };
  assert.deepEqual(readProgress(JSON.stringify({ size: 22, positions: withPosition(withPosition([a], b), a) })), { size: 22, positions: [b, a] });
  assert.deepEqual(readProgress('{'), { size: 19, positions: [] });
  assert.deepEqual(readProgress(JSON.stringify({ size: 500, positions: [null, { book: 'a' }] })), { size: 19, positions: [] });
});
