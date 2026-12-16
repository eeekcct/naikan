import {subject,names} from './subject-labels';
import { workLabels } from './chapters';
import type { Obj } from './model';
export type Field = 'sources' | 'leads' | 'tags' | 'types';
export type Filter = Record<Field, string[]> & { days: number; every: boolean };
export const emptyFilter: Filter = { sources: [], leads: [], tags: [], types: [], days: 0, every: false };
export const fields: Field[] = ['sources', 'leads', 'tags', 'types'];
export const normalize = (s: string) => s.normalize('NFKC').toLowerCase().trim();
export function catalog(items: Obj[], shelf: boolean) {
  return items.map((o) => {
    const kind=subject(o);
    const { sources, leads, other } = workLabels(o.tags);
    return {
      o,
      date: Date.parse(String(o.raw.updated_at)),
      text: normalize([o.title, o.id, o.type, o.summary ?? '', ...o.tags, ...o.aliases,kind,...(names(kind)??[])].join(' ')),
      sources: [...new Set(sources)],
      leads: [...new Set(leads)],
      types: kind===o.type?[o.type]:[o.type,kind],
      tags: [...new Set(shelf ? other : o.tags)],
    };
  });
}
export function evaluate(rows: ReturnType<typeof catalog>, q: string, f: Filter, now = Date.now()) {
  const words = normalize(q).split(/\s+/).filter(Boolean);
  const selected = fields.map((k) => ({ k, set: new Set(f[k]) })).filter((x) => x.set.size);
  const counts: Record<Field, Map<string, number>> = {
    sources: new Map(),
    leads: new Map(),
    tags: new Map(),
    types: new Map(),
  };
  const matches: typeof rows = [];
  for (const row of rows) {
    if (!words.every((w) => row.text.includes(w))) continue;
    if (f.days && !(row.date >= now - f.days * 86400000 && row.date <= now)) continue;
    // Facet counts ignore the current group, but respect all the other groups.
    const failed = selected.filter(({ k, set }) =>
      k === 'tags' && f.every
        ? row.tags.reduce((n, v) => n + Number(set.has(v)), 0) !== set.size
        : !row[k].some((v) => set.has(v)),
    );
    if (failed.length > 1) continue;
    if (!failed.length) matches.push(row);
    for (const k of fields) {
      if (failed.length && (failed[0].k !== k || (k === 'tags' && f.every))) continue;
      for (const v of row[k]) counts[k].set(v, (counts[k].get(v) ?? 0) + 1);
    }
  }
  return { matches, counts };
}
export function ordered(rows: ReturnType<typeof catalog>, order: 'title' | 'date' | 'default', query='') {
  if (order === 'default') {
    const q=normalize(query);
    if(!q)return rows;
    const groups: (typeof rows)[]=[[],[],[],[]];
    for(const row of rows){
      const title=normalize(row.o.title);
      const rank=title===q?0:row.o.aliases.some(v=>normalize(v)===q)?1:title.startsWith(q)?2:3;
      groups[rank].push(row);
    }
    return groups.flat();
  }
  return rows
    .slice()
    .sort((a, b) =>
      order === 'title'
        ? a.o.title.localeCompare(b.o.title)
        : (Number.isFinite(b.date) ? b.date : -Infinity) - (Number.isFinite(a.date) ? a.date : -Infinity),
    );
}
export function toggle(f: Filter, k: Field, v: string): Filter {
  return { ...f, [k]: f[k].includes(v) ? f[k].filter((x) => x !== v) : [...f[k], v] };
}
export function remember(history: string[], q: string) {
  return q.trim() ? [q.trim(), ...history.filter((x) => normalize(x) !== normalize(q))].slice(0, 8) : history;
}

export function appendMatches(result: ReturnType<typeof evaluate>, next: ReturnType<typeof evaluate>) {
  result.matches.push(...next.matches);
  for (const k of fields)
    for (const [v, n] of next.counts[k]) result.counts[k].set(v, (result.counts[k].get(v) ?? 0) + n);
}
