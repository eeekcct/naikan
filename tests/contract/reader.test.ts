import { expect, test } from 'bun:test';
import { documentModel, tableModel } from '../../src/core/reader-content';
import { chooseChapter, readingPositionKey, restorePosition } from '../../src/core/reader';
import type { Work } from '../../src/core/config';

const bytes = (s: string) => new TextEncoder().encode(s);
const markdown = (s: string) => {
  const result = documentModel(bytes(s), 'markdown');
  if (result.status !== 'ready') throw new Error(result.status);
  return result.document;
};

test('one Markdown AST supplies TOC, body and exact heading IDs without HTML or fenced code headings', () => {
  const doc = markdown('# Ａ **B** [Link](#a)\n\n日本語\n====\n\n## 日本語\n\n## 日本語-2\n\n## !!!\n\n```md\n# not a heading\n```\n\n<div>\n# not a heading either\n</div>\n\n> ### Nested\n\n![fixture](https://example.invalid/a.png)');
  expect(doc.headings.map(h => h.id)).toEqual(['a-b-link', '日本語', '日本語-2', '日本語-2-2', 'section', 'nested']);
  expect(doc.headings[0].text).toBe('Ａ B Link');
  const body = JSON.stringify(doc.blocks);
  expect(body).not.toContain('<div>');
  expect(body).toContain('# not a heading');
  expect(body).not.toContain('https://example.invalid');
  expect(body).toContain('"href":"#a"'); // data only; resolveLink handles activation
});

test('paragraph anchors normalize text, count repeated paragraphs, and carry nearest headings', () => {
  const doc = markdown('# Before\n\nＨello   world\n\n> Hello world\n\n# After\n\nHello world');
  expect(doc.paragraphs.map(p => [p.anchor.occurrence, p.headingId])).toEqual([[1, 'before'], [2, 'before'], [3, 'after']]);
  expect(new Set(doc.paragraphs.map(p => p.anchor.hash)).size).toBe(1);
  expect(doc.paragraphs[0].anchor.hash).toMatch(/^[a-f0-9]{16}$/);
});

test('document decoding refuses oversize and malformed UTF-8, LFS pointers and obvious non-text bytes', () => {
  expect(documentModel(new Uint8Array(2 * 1024 * 1024 + 1), 'markdown').status).toBe('size');
  expect(documentModel(new Uint8Array([0xed, 0xa0, 0x80]), 'text').status).toBe('format');
  expect(documentModel(bytes('a\x00b'), 'text').status).toBe('format');
  expect(documentModel(bytes('version https://git-lfs.github.com/spec/v1\noid sha256:' + '0'.repeat(64) + '\nsize 10\n'), 'text').status).toBe('unsupported');
  const plain = documentModel(bytes('\ufeff# Literal\r\n\r\nLine'), 'text');
  expect(plain.status).toBe('ready');
  if (plain.status === 'ready') {
    expect(plain.document.headings).toEqual([]);
    expect(plain.document.paragraphs).toHaveLength(2);
  }
});

test('tables yield inert cells, handle quoted commas and multiline rows, and preserve trailing empty cells', () => {
  expect(tableModel(bytes('"hello, world",="not a formula"'), 'csv').status).toBe('format');
  expect(tableModel(bytes('\ufeff"hello, world",=SUM(A1)\r\n"line\n""two""",\r\n'), 'csv')).toEqual({ status: 'ready', rows: [['hello, world', '=SUM(A1)'], ['line\n"two"', '']], columns: 2 });
  expect(tableModel(bytes('x\t\t\ny'), 'tsv')).toEqual({ status: 'ready', rows: [['x', '', ''], ['y']], columns: 3 });
  expect(tableModel(bytes(''), 'csv')).toEqual({ status: 'ready', rows: [], columns: 0 });
  expect(tableModel(bytes('"x"y'), 'csv').status).toBe('format');
  expect(tableModel(bytes('"x'), 'csv').status).toBe('format');
});

test('table limits count rows, columns, and decoded UTF-8 cell bytes', () => {
  expect(tableModel(new Uint8Array(5 * 1024 * 1024 + 1), 'csv')).toMatchObject({ status: 'size', limit: 'bytes' });
  expect(tableModel(bytes('あ'.repeat(5461) + 'x'), 'csv').status).toBe('ready');
  expect(tableModel(bytes('あ'.repeat(5462)), 'csv')).toMatchObject({ status: 'size', limit: 'cell' });
  expect(tableModel(bytes(','.repeat(100)), 'csv')).toMatchObject({ status: 'size', limit: 'columns' });
  expect(tableModel(bytes('x\n'.repeat(10000)), 'csv').status).toBe('ready');
  expect(tableModel(bytes('x\n'.repeat(10001)), 'csv')).toMatchObject({ status: 'size', limit: 'rows' });
});

const work: Work = { id: 'work', label: 'Work', shelf: 'fiction', editions: [
  { id: 'one', label: 'One', chapters: [{ id: 'intro', label: 'Intro', path: 'intro.md' }, { id: 'end', label: 'End', path: 'end.md' }] },
  { id: 'two', label: 'Two', chapters: [{ id: 'revised', label: 'Revised', path: 'revised.md' }] },
] };
const scope = { accountId: 1, repositoryId: 5, workId: 'work' };
const position = (editionId: string, chapterId: string, order: number) => ({ ...scope, editionId, chapterId, blobSha: 'old', relative: 0.25, order });

test('explicit edition and chapter override history, and a missing edition or chapter never silently changes selection', () => {
  expect(readingPositionKey(position('one', 'intro', 1))).toEqual([1, 5, 'work', 'one']);
  expect(chooseChapter({ work, scope, history: [] })).toMatchObject({ kind: 'chapter', edition: { id: 'one' }, chapter: { id: 'intro' } });
  const history = [position('two', 'revised', 5), position('one', 'end', 2), { ...position('deleted', 'chapter', 30), repositoryId: 9 }];
  expect(chooseChapter({ work, scope, history })).toMatchObject({ kind: 'chapter', edition: { id: 'two' }, chapter: { id: 'revised' } });
  expect(chooseChapter({ work, scope, history, editionId: 'one' })).toMatchObject({ kind: 'chapter', chapter: { id: 'end' } });
  const explicit = chooseChapter({ work, scope, history, editionId: 'one', chapterId: 'intro' });
  expect(explicit).toMatchObject({ kind: 'chapter', chapter: { id: 'intro' } });
  expect('saved' in explicit && explicit.saved).toBeUndefined();
  expect(chooseChapter({ work, scope, history: [...history, position('deleted', 'chapter', 7)] })).toMatchObject({ kind: 'edition-list', reason: 'edition-missing' });
  expect(chooseChapter({ work, scope, history, editionId: 'one', chapterId: 'missing' })).toMatchObject({ kind: 'chapter-list', reason: 'chapter-missing' });
});

test('restoration prefers requested heading, then matching paragraph, old heading, or chapter start', () => {
  const old = markdown('# Heading\n\nIntro\n\nSecond');
  const changed = markdown('# Heading\n\nNew first\n\nSecond\n\n# Search Target');
  const saved = { ...position('one', 'intro', 5), headingId: 'heading', paragraph: old.paragraphs[1].anchor };
  expect(restorePosition({ document: old, blobSha: 'old', saved })).toMatchObject({ kind: 'paragraph', index: 1, relative: 0.25, reason: 'unchanged' });
  expect(restorePosition({ document: changed, blobSha: 'new', saved })).toMatchObject({ kind: 'paragraph', index: 1, relative: 0.25, reason: 'matched' });
  expect(restorePosition({ document: changed, blobSha: 'new', saved, headingId: 'search-target' })).toEqual({ kind: 'heading', id: 'search-target', reason: 'requested' });
  expect(restorePosition({ document: changed, blobSha: 'new', saved, headingId: 'Search-Target' })).toEqual({ kind: 'start', reason: 'requested-heading-missing' });
  expect(restorePosition({ document: markdown('# Heading\n\nUpdated'), blobSha: 'new', saved })).toEqual({ kind: 'heading', id: 'heading', reason: 'paragraph-missing' });
  expect(restorePosition({ document: markdown('# Different\n\nUpdated'), blobSha: 'new', saved })).toEqual({ kind: 'start', reason: 'saved-position-missing' });
});
