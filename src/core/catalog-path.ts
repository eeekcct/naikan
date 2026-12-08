export type TreeEntry = { path: string; type: 'blob' | 'tree' | 'commit'; mode: string; sha: string; size?: number };
export type DirectoryState = 'complete' | 'pending' | 'unavailable';
export type Snapshot = {
  repositoryId: number; sha: string;
  entries: ReadonlyMap<string, TreeEntry>; directories: ReadonlyMap<string, DirectoryState>;
};
export type PathResolution = { status: 'found'; entry: TreeEntry } | { status: 'missing' | 'pending' | 'unavailable' | 'unsafe' };

const unsafeSegment = /[\\/\u0000-\u001f\u007f-\u009f]/u;
const normalSegment = (segment: string) => !!segment && segment !== '.' && segment !== '..' && !unsafeSegment.test(segment);
const tree = (entry: TreeEntry) => entry.type === 'tree' && entry.mode === '040000';
export const regular = (entry: TreeEntry) => entry.type === 'blob' && (entry.mode === '100644' || entry.mode === '100755');

export function createSnapshot(input: {
  repositoryId: number; sha: string; entries: readonly TreeEntry[]; directories: Readonly<Record<string, DirectoryState>>;
}): Snapshot {
  const entries = new Map<string, TreeEntry>();
  const duplicates = new Set<string>();
  for (const entry of input.entries) {
    if (entries.has(entry.path)) duplicates.add(entry.path);
    entries.set(entry.path, { ...entry });
  }
  // Contradictory records cannot become openable by winning insertion order.
  for (const path of duplicates) entries.set(path, { path, type: 'commit', mode: '', sha: '' });
  return { repositoryId: input.repositoryId, sha: input.sha, entries, directories: new Map(Object.entries(input.directories)) };
}

export function resolvePath(snapshot: Snapshot, path: string): PathResolution {
  const parts = path.split('/');
  if (!parts.every(normalSegment)) return { status: 'unsafe' };
  let parent = '';
  for (let i = 0; i < parts.length; i++) {
    const state = snapshot.directories.get(parent) ?? 'pending';
    if (state === 'unavailable') return { status: 'unavailable' };
    const next = parent ? `${parent}/${parts[i]}` : parts[i];
    const entry = snapshot.entries.get(next);
    if (!entry) return { status: state === 'complete' ? 'missing' : 'pending' };
    if (i === parts.length - 1) return tree(entry) || regular(entry) ? { status: 'found', entry } : { status: 'unsafe' };
    if (!tree(entry)) return { status: 'unsafe' };
    parent = next;
  }
  return { status: 'unsafe' };
}

// Rolling-row wildcard matcher: no regex constructed from repository patterns.
function matchSegment(pattern: string, segment: string): boolean {
  let prefix = 0, cursor = 0, star = -1, retry = 0;
  while (cursor < segment.length) {
    if (pattern[prefix] === '*') { star = prefix++; retry = cursor; }
    else if (pattern[prefix] === segment[cursor]) { prefix++; cursor++; }
    else if (star >= 0) { prefix = star + 1; cursor = ++retry; }
    else return false;
  }
  while (pattern[prefix] === '*') prefix++;
  return prefix === pattern.length;
}

export function matchGlob(pattern: string, path: string): boolean {
  const pieces = pattern.split('/');
  const parts = path.split('/');
  let current = new Uint8Array(parts.length + 1);
  current[0] = 1;
  for (const piece of pieces) {
    const next = new Uint8Array(parts.length + 1);
    if (piece === '**') {
      next[0] = current[0];
      for (let i = 1; i <= parts.length; i++) next[i] = current[i] || next[i - 1];
    } else {
      for (let i = 1; i <= parts.length; i++) if (current[i - 1] && matchSegment(piece, parts[i - 1])) next[i] = 1;
    }
    current = next;
  }
  return !!current[parts.length];
}

export type LinkTarget =
  | { kind: 'blocked' }
  | { kind: 'unresolved'; reason: 'missing' | 'pending' | 'unavailable' }
  | { kind: 'external-confirmation'; url: string }
  | { kind: 'internal'; repositoryId: number; snapshotSha: string; path: string; headingId?: string; entry: TreeEntry };

const controlOrBackslash = /[\\\u0000-\u001f\u007f-\u009f]/u;
export function resolveLink({ snapshot, from, href, image = false, isAllowed }: {
  snapshot: Snapshot; from: string; href: string; image?: boolean; isAllowed: (repositoryId: number) => boolean;
}): LinkTarget {
  const blocked = { kind: 'blocked' } as const;
  if (!isAllowed(snapshot.repositoryId) || !href || href.trim() !== href || controlOrBackslash.test(href)) return blocked;
  const origin = resolvePath(snapshot, from);
  if (origin.status !== 'found' || !regular(origin.entry)) return blocked;
  if (/^[a-z][a-z0-9+.-]*:/i.test(href)) {
    if (image || !/^https:\/\/[^/?#]/i.test(href)) return blocked;
    try {
      const url = new URL(href);
      return url.protocol === 'https:' && url.hostname && !url.username && !url.password ?
        { kind: 'external-confirmation', url: url.href } : blocked;
    } catch { return blocked; }
  }
  const hash = href.indexOf('#');
  const relative = hash < 0 ? href : href.slice(0, hash);
  if (relative.startsWith('/') || relative.includes('?')) return blocked;
  let path: string;
  let headingId: string | undefined;
  try {
    headingId = hash < 0 ? undefined : decodeURIComponent(href.slice(hash + 1)) || undefined;
    if (headingId && controlOrBackslash.test(headingId)) return blocked;
    if (!relative) path = from;
    else {
      const stack = from.split('/').slice(0, -1);
      // Traversed prefixes must be real directories even when subsequently popped.
      const parts = relative.split('/');
      for (let i = 0; i < parts.length; i++) {
        const segment = decodeURIComponent(parts[i]);
        if (segment === '..') { if (!stack.length) return blocked; stack.pop(); }
        else if (segment !== '.') {
          if (!normalSegment(segment) || /[:%]/u.test(segment)) return blocked;
          stack.push(segment);
          if (i < parts.length - 1) {
            const branch = resolvePath(snapshot, stack.join('/'));
            if (branch.status !== 'found') return branch.status === 'unsafe' ? blocked : { kind: 'unresolved', reason: branch.status };
            if (!tree(branch.entry)) return blocked;
          }
        }
      }
      path = stack.join('/');
    }
  } catch { return blocked; }
  const result = resolvePath(snapshot, path);
  if (result.status !== 'found') return result.status === 'unsafe' ? blocked : { kind: 'unresolved', reason: result.status };
  if (image && (!regular(result.entry) || !/\.(png|jpe?g)$/i.test(path))) return blocked;
  if (!regular(result.entry) && headingId) return blocked;
  return { kind: 'internal', repositoryId: snapshot.repositoryId, snapshotSha: snapshot.sha, path, headingId, entry: result.entry };
}
