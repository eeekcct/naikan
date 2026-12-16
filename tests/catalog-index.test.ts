import { expect, test } from 'bun:test';
import { catalog, emptyFilter, evaluate } from '../src/brain/catalog';
import { batchSize, createCatalog } from '../src/brain/catalog-index';
import type { Obj } from '../src/brain/model';
import { pageSlice } from '../src/brain/viewer-model';

function item(i: number): Obj {
  const id = 'work-' + i;
  return {
    id, title: '作品' + i, type: 'work', revision: 1, data: {}, content: [], relations: [],
    raw: { updated_at: '2026-01-01' }, status: 'active', aliases: ['ＡＢＣ'],
    tags: ['source-work:原作' + (i % 100), 'lead:人物' + (i % 80),
      'common', 'series-' + (i % 300), 'rare-' + i, 'rare-' + i, 'x', 'y', 'z'],
  };
}

test('reusable facet counts and ordered candidates agree with scan semantics', () => {
  const items = Array.from({ length: 1059 }, (_, i) => item(i));
  for (const shelf of [true, false]) {
    const index = createCatalog(items, shelf);
    expect(index.rows.length).toBe(batchSize);
    expect(index.lookup('', emptyFilter)).toBeUndefined();
    index.extend();
    expect(index.extend()).toBe(true);
    const rows = catalog(items, shelf);
    for (const f of [
      {}, { tags: ['rare-1058', 'rare-30', 'rare-30'] }, { sources: ['原作3', '原作4'] },
      { tags: ['common', 'absent'], every: true }, { leads: ['人物4'] },
      { tags: ['rare-9', 'common'], every: true }, { types: ['missing'] },
    ]) {
      const filter = { ...emptyFilter, ...f };
      expect(index.lookup('', filter)).toEqual(evaluate(rows, '', filter));
    }
    for (const filter of [{ tags: ['common'] }, { days: 7 }, { tags: ['rare-8'], leads: ['人物8'] }])
      expect(index.lookup('', { ...emptyFilter, ...filter })).toBeUndefined();
    expect(index.lookup('abc', emptyFilter)).toBeUndefined();
  }
});

test('50,000 works with 400,000 distinct assignments, last page and long-tail selection', () => {
  const items = Array.from({ length: 50000 }, (_, i) => item(i));
  const index = createCatalog(items, true);
  while (!index.extend()) { /* no timers in the synchronous fixture */ }
  const result = index.lookup('', { ...emptyFilter, tags: ['rare-49999'] })!;
  expect(result.matches.map(row => row.o.id)).toEqual(['work-49999']);
  expect(result.counts.tags.get('common')).toBe(50000);
  expect(result.counts.sources.get('原作99')).toBe(1);
  expect(pageSlice(index.rows, 999, 50).visible.at(-1)?.o.id).toBe('work-49999');
  expect(createCatalog(items.slice(0, 30), true).lookup('', { ...emptyFilter, tags: ['rare-49999'] })?.matches).toHaveLength(0);
}, 15000);
