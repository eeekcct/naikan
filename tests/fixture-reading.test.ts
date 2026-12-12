import { expect, test } from 'bun:test';
import { existsSync, mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fixtureProvider } from '../src/ui/fixture';
import { resolveReadingTarget } from '../src/ui/reading';
import { createFixtureReadingStore } from './integration/fixture-reading-store';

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
      import { createFixtureReadingStore } from './tests/integration/fixture-reading-store';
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
