import { normalize } from './catalog';
import type { TreeRow } from './hierarchy';
import { cmp, safePath } from './model';

export function directory(paths: readonly string[], folder: string, query: string, recursive: boolean) {
  const prefix = folder ? folder + '/' : '',
    term = normalize(query);
  const folders = new Map<string, number>();
  const files: string[] = [];
  for (const path of paths) {
    if (!path.startsWith(prefix) || !safePath(path)) continue;
    const rest = path.slice(prefix.length),
      slash = rest.indexOf('/');
    if (slash >= 0 && !(term && recursive)) {
      const name = rest.slice(0, slash);
      if (!term || normalize(name).includes(term)) folders.set(name, (folders.get(name) ?? 0) + 1);
    } else if (!term || normalize(rest).includes(term)) files.push(path);
  }
  return [
    ...Array.from(folders.keys())
      .sort(cmp)
      .map((name) => ({ path: prefix + name, name, count: folders.get(name) })),
    ...files.sort(cmp).map((path) => ({ path, name: path.slice(path.lastIndexOf('/') + 1), count: undefined })),
  ];
}
export function pageSlice<T>(items: readonly T[], index: number, size: number) {
  const pages = Math.max(1, Math.ceil(items.length / size)),
    page = Math.max(0, Math.min(pages - 1, index));
  return { pages, page, visible: items.slice(page * size, (page + 1) * size) };
}
// Preserve the path to each hit without changing the stored expansion state.
export function treeWindow(rows: TreeRow[], closed: ReadonlySet<string>, query: string) {
  const term = normalize(query),
    stack: number[] = [],
    keep = new Set<number>();
  let hidden = Infinity;
  return rows
    .map((r, i) => {
      stack.length = r.depth;
      if (r.depth <= hidden) hidden = Infinity;
      const branch = (rows[i + 1]?.depth ?? 0) > r.depth;
      const match =
        !!term && normalize([r.object.title, r.object.id, ...r.object.aliases].join(' ')).includes(term);
      if (term) {
        if (match) {
          for (const parent of stack) keep.add(parent);
          keep.add(i);
        }
      } else if (hidden === Infinity) {
        keep.add(i);
        if (branch && closed.has(r.object.id)) hidden = r.depth;
      }
      stack.push(i);
      return { r, i, match, branch };
    })
    .filter(({ i }) => keep.has(i));
}
