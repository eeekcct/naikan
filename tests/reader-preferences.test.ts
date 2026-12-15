import { expect, test } from 'bun:test';
import { decodeReaderPreferences, encodeReaderPreferences, readerDefaults } from '../src/brain/reader-preferences';

test('reader display settings and auto-save round-trip without identifiers or book data', () => {
  const prefs = { theme: 3, scale: 1.1, serif: true, wide: true, margin: true, vertical: true, autoSave: true };
  const extra = { ...prefs, coast: true, position: 'private', chapter: 'private', repository: 'private' };
  const encoded = encodeReaderPreferences(extra);
  expect(JSON.parse(encoded)).toEqual(prefs);
  expect(decodeReaderPreferences(encoded)).toEqual(prefs);
  expect(decodeReaderPreferences(encodeReaderPreferences({ ...prefs, autoSave: false })).autoSave).toBe(false);
});
test('fresh installs and malformed settings cannot enable position tracking', () => {
  expect(readerDefaults.autoSave).toBe(false);
  for (const raw of [
    null,
    'bad',
    'null',
    '[]',
    'true',
    ' '.repeat(1100),
    '{"theme":9,"scale":2,"autoSave":"true","wide":1}',
  ]) {
    expect(decodeReaderPreferences(raw)).toEqual(readerDefaults);
  }
  expect(decodeReaderPreferences('{"theme":1,"scale":1.05,"serif":true}')).toEqual({
    ...readerDefaults,
    theme: 1,
    serif: true,
  });
  for (let n = 8; n <= 18; n++)
    expect(decodeReaderPreferences(JSON.stringify({ scale: n / 10 })).scale).toBe(n / 10);
});
