import { expect, test } from 'bun:test';
import { fixtureProvider } from './fixture';
import type { Chapter, Result } from './port';
import { resolveReaderContent } from './reading';

const book = fixtureProvider.books[0];
const { id: edition, chapters } = book.editions[0];
const original = chapters[0];
const chapter = { ...original, blocks: [] };
const metadata = { ...book, editions: [{ ...book.editions[0], chapters: [chapter] }] };
const target = { book: book.id, edition, chapter: chapter.id, anchor: original.blocks[1].id };

test('reader waits for repository chapter bodies and checks saved anchors only after content loads', () => {
  let response: Result<Chapter> = { status: 'loading' };
  const load = () => response;
  expect(resolveReaderContent(metadata, {}, [target], load)).toEqual({ status: 'loading' });
  response = { status: 'failed' };
  expect(resolveReaderContent(metadata, {}, [target], load)).toEqual({ status: 'failed' });
  response = { status: 'ready', value: original };
  expect(resolveReaderContent(metadata, {}, [target], load)).toMatchObject({ status: 'ready', target, notice: undefined });
  expect(resolveReaderContent(metadata, { ...target, anchor: 'missing' }, [], load)).toMatchObject({ status: 'ready', notice: 'anchor-missing' });
});

test('reader does not call the body port with unknown chapter identifiers', () => {
  const load = () => { throw new Error('unvalidated chapter request'); };
  expect(resolveReaderContent(metadata, { edition, chapter: 'unknown' }, [], load).status).toBe('chapter-missing');
});
