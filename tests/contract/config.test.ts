import { expect, test } from 'bun:test';
import { homeEntries, navigationOrder, parseConfig } from '../../src/core/config';
import example from '../../schema/naikan-config.v1.example.json';

const bytes = (source: string) => new TextEncoder().encode(source);
const load = (value: unknown) => parseConfig(bytes(JSON.stringify(value)));

test('the distributable synthetic example satisfies the bundled schema', () => {
  expect(load(example).status).toBe('valid');
});

test('missing settings enable default home, navigation, and search', () => {
  const result = parseConfig();
  expect(result.status).toBe('absent');
  expect(homeEntries(result.config).map(e => e.id)).toEqual(['search', 'explore']);
  expect(navigationOrder(result.config)).toEqual(['home', 'explore', 'bookshelf', 'search']);
  expect(result.config.search.include).toEqual(['**']);
});

test('configured home preserves sections after search, with exploration always reachable', () => {
  const result = load({ version: 1, categories: [{ id: 'books', label: 'Books', include: ['docs/**'] }],
    home: { sections: ['bookshelf', 'books'] }, navigation: { order: ['search', 'home'] } });
  expect(result.status).toBe('valid');
  expect(homeEntries(result.config).map(e => e.id)).toEqual(['search', 'bookshelf', 'books', 'explore']);
  expect(navigationOrder(result.config)).toEqual(['search', 'home', 'explore', 'bookshelf']);
});

test('default home keeps category definition order and category identity separate from routes', () => {
  const result = load({ version: 1, categories: ['z', 'search'].map(id => ({ id, label: id, include: [] })) });
  expect(result.status).toBe('valid');
  expect(homeEntries(result.config)).toEqual([{ kind: 'route', id: 'search' }, { kind: 'category', id: 'z' },
    { kind: 'category', id: 'search' }, { kind: 'route', id: 'explore' }]);
});

test('JSON errors distinguish invalid UTF-8, excess size, syntax, and escaped duplicate keys', () => {
  expect(parseConfig(new Uint8Array([0xc0, 0xaf]))).toMatchObject({ status: 'invalid', reason: 'utf8' });
  expect(parseConfig(new Uint8Array(65537)).status).toBe('invalid');
  expect(parseConfig(new Uint8Array(65537)).reason).toBe('size');
  expect(parseConfig(bytes('{"version":1,}')).reason).toBe('json');
  expect(parseConfig(bytes('{"version":1,"search":{"include":[],"inclu\\u0064e":[]}}')).reason).toBe('duplicate-key');
  expect(parseConfig(bytes('{"version":1,"search":{"metadata":[{"path":"a","__proto__":1,"__proto__":2}]}}')).reason).toBe('duplicate-key');
  expect(parseConfig(bytes('['.repeat(4000) + '0' + ']'.repeat(4000))).reason).toBe('schema');
});

test('config rejects unknown settings, future versions, unsafe paths and glob operators', () => {
  for (const value of [
    { version: 2 }, { version: 1, search: { '$ref': 'https://example.invalid/config' } },
    { version: 1, '$schema': 'https://example.invalid/schema' },
    { version: 1, home: { sections: ['missing'] } }, { version: 1, home: { sections: ['bookshelf', 'bookshelf'] } },
    { version: 1, navigation: { order: ['home', 'home'] } }, { version: 1, navigation: { order: ['other'] } },
    { version: 1, bookshelf: [{ id: 'book', label: 'Book', shelf: 'technical', editions: [] }] },
    { version: 1, categories: [{ id: 'bookshelf', label: 'Reserved', include: [] }] },
    ...['a//b', '.', '../a', '/a', 'a\\b', 'https://example.invalid', 'a/ab**', 'a/{x,y}', 'a/?.txt', 'a/(x|y)', 'a/b\u0085', 'a\n'].map(path => ({ version: 1, search: { include: [path] } })),
    { version: 1, search: { metadata: [{ path: 'a*' }] } },
    { version: 1, search: { include: Array(101).fill('x') } },
    { version: 1, search: { include: ['a'.repeat(513)] } },
    { version: 1, categories: [{ id: 'book', label: 'a'.repeat(121), include: [] }] },
  ]) expect(load(value)).toMatchObject({ status: 'invalid', reason: 'schema', config: { version: 1, categories: [] } });
});

test('duplicate IDs are scoped to the containing list and metadata paths are unique', () => {
  const chapter = { id: 'same', label: 'Chapter', path: 'docs/a.md' };
  const edition = { id: 'same', label: 'Edition', chapters: [chapter] };
  const book = { id: 'same', label: 'Book', shelf: 'fiction', editions: [edition] };
  const category = { id: 'same', label: 'Category', include: [] };
  expect(load({ version: 1, bookshelf: [book, { ...book, id: 'other' }], categories: [category] }).status).toBe('valid');
  for (const value of [{ bookshelf: [book, book] }, { bookshelf: [{ ...book, editions: [edition, edition] }] },
    { bookshelf: [{ ...book, editions: [{ ...edition, chapters: [chapter, chapter] }] }] },
    { categories: [category, category] }, { search: { metadata: [{ path: 'docs/a.md' }, { path: 'docs/a.md' }] } },
  ]) expect(load({ version: 1, ...value }).reason).toBe('duplicate-reference');
});
