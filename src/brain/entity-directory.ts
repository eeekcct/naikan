import {normalize} from './catalog';
import {entityKind} from './entity-graph';
import type {Obj} from './model';

// Work only on the resolved, ordered projection. Never expand links or guess
// directory membership from a collection ID, a title or a tag.
export function entityDirectory(items: Obj[]) {
  if (!items.length || !items.every(entityKind)) return;
  const kinds = new Set<string>();
  const rows = items.map(item => {
    const kind = entityKind(item);
    kinds.add(kind);
    return {item, kind, names: [item.title, ...item.aliases].map(normalize)};
  });
  return {rows, kinds};
}

export function matchDirectory(index: NonNullable<ReturnType<typeof entityDirectory>>, query: string, selected: string) {
  const words = normalize(query).split(/\s+/).filter(Boolean);
  const counts = new Map<string, number>();
  const matches: Obj[] = [];
  const aliases = new Map<string, string>();
  const kind = index.kinds.has(selected) ? selected : '';
  let total = 0;
  for (const row of index.rows) {
    if (!words.every(word => row.names.some(name => name.includes(word)))) continue;
    total++;
    counts.set(row.kind, (counts.get(row.kind) ?? 0) + 1);
    if (kind && kind !== row.kind) continue;
    matches.push(row.item);
    const missing = words.find(word => !row.names[0].includes(word));
    if (missing) aliases.set(row.item.id, row.item.aliases[row.names.findIndex(name => name.includes(missing)) - 1]);
  }
  return {matches, counts, kind, total, aliases};
}
