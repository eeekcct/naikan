import { catalog, emptyFilter, evaluate, fields, type Field, type Filter } from './catalog';
import type { Obj } from './model';

type Rows = ReturnType<typeof catalog>;
type Result = ReturnType<typeof evaluate>;
export const batchSize = 512;

// A catalog belongs to exactly one ordered, already-authorized view. Never
// reuse postings across repositories, revisions, shelf groups or tag modes.
export function createCatalog(items: Obj[], shelf: boolean) {
  const rows: Rows = [];
  const all = evaluate(rows, '', emptyFilter);
  const postings: Record<Field, Map<string, number[]>> = {
    sources: new Map(), leads: new Map(), types: new Map(), tags: new Map(),
  };

  function extend() {
    const next = catalog(items.slice(rows.length, rows.length + batchSize), shelf);
    for (const row of next) {
      const index = rows.length;
      rows.push(row);
      for (const field of fields) {
        const values = postings[field];
        for (const value of row[field]) {
          let ids = values.get(value);
          if (!ids) values.set(value, ids = []);
          ids.push(index);
          all.counts[field].set(value, ids.length);
        }
      }
    }
    return rows.length === items.length;
  }

  // One selected group needs counts for the *unfiltered* group, but
  // other groups count only matching rows. Reuse those global counts.
  function lookup(q: string, filter: Filter): Result | undefined {
    if (rows.length !== items.length || q.trim() || filter.days) return;
    const selected = fields.filter(k => filter[k].length);
    if (!selected.length) return { matches: rows, counts: all.counts };
    if (selected.length !== 1) return;
    const field = selected[0];
    const lists = filter[field].map(value => postings[field].get(value) ?? []);
    const every = field === 'tags' && filter.every;
    // Keep broad intersections and unions off the synchronous render path.
    const smallest = lists.reduce((a, b) => a.length <= b.length ? a : b);
    if ((every ? smallest.length : lists.reduce((n, list) => n + list.length, 0)) > batchSize) return;
    const ids = every ? smallest : [...new Set(lists.flat())].sort((a, b) => a - b);
    const result = evaluate(ids.map(i => rows[i]), '', filter);
    if (!every) result.counts[field] = all.counts[field];
    return result;
  }

  extend();
  return { rows, extend, lookup, size: items.length };
}
