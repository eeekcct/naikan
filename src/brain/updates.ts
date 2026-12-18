import type {Brain, Obj} from './model';

export const isContent = (o: Obj) => o.status === 'active' && o.type !== 'collection' && o.type !== 'page';

// Retain only IDs that are visible in the newly accepted snapshot. This is
// about changed objects, not file counts or edits to separate body files.
export function syncedContent(from: Brain | null, to: Brain | null) {
  if (!from || !to || from.invalid || to.invalid || from.id !== to.id ||
      !from.source.identity || from.source.identity !== to.source.identity) return;
  const ids = new Set<string>();
  let added = 0;
  for (const item of to.objects.values()) {
    if (!isContent(item)) continue;
    const old = from.objects.get(item.id);
    if (!old || !isContent(old)) added++;
    else {
      const a = from.index?.get(item.id), b = to.index?.get(item.id);
      if (item.revision === old.revision && (!a || !b || a.sha256 === b.sha256)) continue;
    }
    ids.add(item.id);
  }
  return {ids, added, updated: ids.size - added};
}

export function newestFirst(a: number, b: number, left: Obj, right: Obj) {
  return (Number.isFinite(b) ? b : -Infinity) - (Number.isFinite(a) ? a : -Infinity)
    || left.id.localeCompare(right.id);
}
