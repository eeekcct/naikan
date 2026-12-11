import { expect, test } from 'bun:test';
import { existsSync, mkdtempSync, readFileSync, readdirSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fixtureProvider } from '../src/ui/fixture';
import { resolveReadingTarget } from '../src/ui/reading';
import { createFixtureReadingStore } from '../scripts/android-reading-fixture/stage/src/application/fixture-store';
import { stageFixture } from '../scripts/android-reading-fixture/stage.mjs';

const revised = { book: 'lighthouse', edition: 'revised', chapter: 'tide', anchor: 'tide-2' };
const original = { book: 'lighthouse', edition: 'original', chapter: 'arrival', anchor: 'arrival-2' };

test('cold process resolves the saved non-default edition, chapter and paragraph', () => {
  const dir = mkdtempSync(join(tmpdir(), 'naikan-reading-test-'));
  const record = join(dir, 'reading.json');
  try {
    const first = createFixtureReadingStore({
      read: () => existsSync(record) ? readFileSync(record, 'utf8') : null,
      write(value) {
        writeFileSync(`${record}.pending`, value, { flush: true });
        renameSync(`${record}.pending`, record);
        return true;
      },
    });
    expect(first.load().positions).toEqual([]);
    expect(first.savePosition(original)).toBe(true);
    expect(first.savePosition(revised)).toBe(true);
    expect(first.savePosition({ ...revised, anchor: 'not-a-paragraph' })).toBe(false);
    first.saveSize(26);
    // New interpreter; no module state from the writer is available to the reader.
    const child = Bun.spawnSync([process.execPath, '--eval', `
      import { readFileSync } from 'node:fs';
      import { fixtureProvider } from './src/ui/fixture';
      import { resolveReadingTarget } from './src/ui/reading';
      import { createFixtureReadingStore } from './scripts/android-reading-fixture/stage/src/application/fixture-store';
      const store = createFixtureReadingStore({ read: () => readFileSync(${JSON.stringify(record)}, 'utf8'), write: () => false });
      const { positions, size } = store.load();
      const selection = resolveReadingTarget(fixtureProvider.books[0], {}, positions);
      console.log(JSON.stringify({ size, target: selection.target, notice: selection.notice }));
    `], { cwd: join(import.meta.dir, '..') });
    expect(child.stderr.toString()).toBe('');
    expect(child.exitCode).toBe(0);
    expect(JSON.parse(child.stdout.toString())).toEqual({ size: 26, target: revised });
    const book = fixtureProvider.books[0];
    expect(resolveReadingTarget(book, { edition: 'original' }, first.load().positions)).toMatchObject({ target: original });
    expect(book.editions[1].chapters[1].blocks.find(block => block.id === revised.anchor)?.role).toBe('paragraph');
  } finally { rmSync(dir, { recursive: true }); }
});

test('an unacknowledged write does not report saved or create an in-memory resume', () => {
  const store = createFixtureReadingStore({ read: () => null, write: () => false });
  expect(store.savePosition(revised)).toBe(false);
  expect(store.load().positions).toEqual([]);
  let writes = 0;
  const corrupt = createFixtureReadingStore({ read: () => '{', write: () => { writes++; return false; } });
  expect(corrupt.savePosition(revised)).toBe(false);
  expect(corrupt.load().positions).toEqual([]);
  expect(writes).toBe(0);
});

test('staging keeps the real reader routes but excludes ordinary app runtime and modules', () => {
  const dir = mkdtempSync(join(tmpdir(), 'naikan-reading-stage-'));
  const destination = join(dir, 'app');
  try {
    stageFixture(destination);
    expect(readdirSync(join(destination, 'src/app')).sort()).toEqual(['_layout.tsx', 'book', 'bookshelf.tsx', 'connection.tsx', 'index.tsx', 'read']);
    expect(readdirSync(join(destination, 'src/application')).sort()).toEqual(['fixture-store.ts', 'native-runtime.d.ts', 'root.d.ts', 'root.native.tsx']);
    expect(readdirSync(join(destination, 'modules'))).toEqual(['naikan-reading-fixture']);
    expect(readFileSync(join(destination, 'src/ui/reader.tsx'), 'utf8')).toBe(readFileSync(join(import.meta.dir, '../src/ui/reader.tsx'), 'utf8'));
    const { expo } = JSON.parse(readFileSync(join(destination, 'app.json'), 'utf8'));
    expect(expo.android).toMatchObject({ package: 'org.naikan.readingfixture', blockedPermissions: ['android.permission.INTERNET'], allowBackup: false });
    expect(() => stageFixture(destination)).toThrow();
  } finally { rmSync(dir, { recursive: true }); }
});