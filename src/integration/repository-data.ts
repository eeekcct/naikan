import { buildSearchIndex, categoriesFor, createSnapshot, headingEligible, regular, resolvePath, searchIndex, viewFor,
  type DirectoryState, type HeadingBatch, type SearchIndex, type Snapshot } from '../core/catalog';
import { parseConfig, type Config } from '../core/config';
import type { GitHubRepositorySource, RepositorySnapshot, TreeEntry } from '../core/githubRepository';
import { GitHubError } from '../core/githubTransport';
import type { GitHubSession, RepositoryAccess } from '../core/session';
import type { Access, Block, Chapter, ContentStatus, DataProvider, Directory, Document, Entry, Repo, Result } from '../ui/port';
import { materializePreview } from './preview';
import { materializeShelf } from './shelf';

export interface RepositoryDataOptions {
  session: Pick<GitHubSession, 'status' | 'list' | 'access' | 'recheck'>;
  source: Pick<GitHubRepositorySource, 'resolve' | 'tree' | 'blob'>;
  invalidate(): void;
}
export interface RepositoryData extends DataProvider {
  /** Reconcile the session's current lease after startup, rechecks and lifecycle transitions. */
  sync(): void;
  dispose(): void;
  chapter(book: string, edition: string, chapter: string): Result<Chapter>;
}
type State = {
  permit: RepositoryAccess;
  repo: Repo;
  upstream?: RepositorySnapshot;
  snapshot?: Snapshot;
  config: Config;
  index?: SearchIndex;
  meta: Map<string, TreeEntry>;
  children: Map<string, TreeEntry[]>;
  directories: Map<string, DirectoryState>;
  treeStatus: Map<string, ContentStatus>;
  ids: Map<string, string>;
  paths: Map<string, string>;
  documents: Map<string, Result<Document>>;
  headings: Map<string, NonNullable<ReturnType<HeadingBatch['get']>>>;
  shelfIds: Map<string, string>;
  shelf?: ReturnType<typeof materializeShelf>;
  onAbort(): void;
};
let nextId = 0;
const opaque = () => `n${(++nextId).toString(36)}`;
const basename = (path: string) => path.slice(path.lastIndexOf('/') + 1);
const parent = (path: string) => path.split('/').slice(0, -1).join('/');
const compare = (a: string, b: string) => a < b ? -1 : a > b ? 1 : 0;
const safeSegment = (name: string) => !!name && name !== '.' && name !== '..' && !/[\\\u0000-\u001f\u007f-\u009f]/u.test(name);
const displayKind = (state: State, item: TreeEntry): Entry['kind'] => {
  if (item.type === 'tree') return 'folder';
  if (!regular(item)) return 'other';
  const view = viewFor(state.config, item.path);
  return view === 'unsupported' ? 'other' : view;
};
function errorStatus(error: unknown): ContentStatus {
  if (!(error instanceof GitHubError)) return 'failed';
  switch (error.code) {
    case 'locked': case 'denied': case 'identity': return 'locked';
    case 'limit': return 'limit';
    case 'unsupported': return 'unsupported';
    case 'invalid': case 'invalid-response': return 'invalid';
    default: return 'failed';
  }
}

/** In-memory projection of the current session's authorized, pinned snapshots. */
export function createRepositoryData({ session, source, invalidate }: RepositoryDataOptions): RepositoryData {
  const states = new Map<number, State>();
  let queue = Promise.resolve();
  let notified = false;
  let disposed = false;
  const changed = () => {
    if (notified || disposed) return;
    notified = true;
    queueMicrotask(() => { notified = false; if (!disposed) invalidate(); });
  };
  const drop = (state: State) => {
    const id = state.permit.repository.id;
    if (states.get(id) !== state) return;
    states.delete(id);
    state.permit.signal.removeEventListener('abort', state.onAbort);
    state.meta.clear();
    state.children.clear();
    state.documents.clear();
    state.headings.clear();
    state.ids.clear();
    state.paths.clear();
    state.shelfIds.clear();
    state.shelf = undefined;
    state.snapshot = undefined;
    state.index = undefined;
    state.config = parseConfig().config;
    changed();
  };
  const live = (state: State) => {
    if (disposed || states.get(state.permit.repository.id) !== state) return false;
    try { state.permit.assert(); return true; }
    catch { drop(state); return false; }
  };
  const active = () => [...states.values()].filter(live);
  const access = (): Access => disposed ? 'locked' :
    session.status === 'authorized' || session.status === 'empty' ? 'ready' :
      session.status === 'uninitialized' || session.status === 'checking' ? 'checking' : 'locked';
  const publishTree = (state: State) => {
    const upstream = state.upstream!;
    state.snapshot = createSnapshot({ repositoryId: upstream.repositoryId, sha: upstream.commitSha,
      entries: [...state.meta.values()], directories: Object.fromEntries(state.directories) });
    state.index = buildSearchIndex(state.snapshot, state.config, { headings: state.headings });
    state.shelf = materializeShelf(state.snapshot, state.config, key => {
      let id = state.shelfIds.get(key);
      if (!id) { id = opaque(); state.shelfIds.set(key, id); }
      return id;
    }, path => readBlocks(state, path));
  };
  const dispatch = (state: State, run: () => Promise<void>, fail: (status: ContentStatus) => void) => {
    queue = queue.then(async () => {
      if (!live(state)) return;
      try { await run(); }
      catch (error) { if (live(state)) fail(errorStatus(error)); }
      finally { changed(); }
    });
  };
  const loadTree = (state: State, path: string) => {
    if (state.treeStatus.has(path) || !live(state)) return;
    state.treeStatus.set(path, 'loading');
    const fail = (status: ContentStatus) => {
      state.treeStatus.set(path, status);
      state.directories.set(path, 'unavailable');
      if (state.upstream) publishTree(state);
    };
    dispatch(state, async () => {
      const request = { signal: state.permit.signal };
      const upstream = state.upstream ?? await source.resolve(state.permit.repository.id, request);
      if (!live(state)) return;
      if (upstream.repositoryId !== state.permit.repository.id) throw new GitHubError('identity');
      state.upstream = upstream;
      const tree = await source.tree(upstream, path, { ...request, recursive: path === '' });
      if (!live(state)) return;
      if (tree.kind === 'limit') { fail('limit'); return; }
      if (!path) {
        // The reserved root config is the only blob read before a document is opened.
        const configEntry = tree.entries.find(item => item.path === 'naikan.json' && regular(item));
        if (configEntry) {
          let bytes: Uint8Array | undefined;
          try { bytes = await source.blob(upstream, configEntry.path, request); }
          catch (error) { if (errorStatus(error) !== 'limit') throw error; }
          if (!live(state)) return;
          state.config = parseConfig(bytes).config;
        }
      }
      state.treeStatus.delete(path);
      state.directories.set(path, 'complete');
      for (const item of tree.entries) {
        if (!state.meta.has(item.path)) {
          const key = parent(item.path);
          const items = state.children.get(key);
          if (items) items.push(item);
          else state.children.set(key, [item]);
          state.meta.set(item.path, item);
        }
        if (tree.recursive && item.type === 'tree') state.directories.set(item.path, 'complete');
      }
      publishTree(state);
    }, fail);
  };
  const sync = () => {
    if (disposed) return;
    const inventory = access() === 'ready' ? session.list() : [];
    const ids = new Set(inventory.map(repo => repo.id));
    for (const state of states.values()) if (live(state) && !ids.has(state.permit.repository.id)) drop(state);
    for (const { id } of inventory) {
      if (states.has(id)) continue;
      let permit: RepositoryAccess;
      try { permit = session.access(id); permit.assert(); }
      catch { continue; }
      if (permit.repository.id !== id) continue;
      const { name, owner } = permit.repository;
      const state: State = { permit, repo: { id: opaque(), label: name, description: owner },
        config: parseConfig().config, meta: new Map(), children: new Map(), directories: new Map([['', 'pending']]),
        treeStatus: new Map(), ids: new Map(), paths: new Map(), documents: new Map(), headings: new Map(),
        shelfIds: new Map(), onAbort: () => drop(state) };
      states.set(id, state);
      permit.signal.addEventListener('abort', state.onAbort, { once: true });
      loadTree(state, '');
    }
    changed();
  };
  const toEntry = (state: State, item: TreeEntry, label = basename(item.path), category?: string): Entry => {
    let id = state.ids.get(item.path);
    if (!id) { id = opaque(); state.ids.set(item.path, id); state.paths.set(id, item.path); }
    return { id, label, path: item.path, repo: state.repo.id, kind: displayKind(state, item),
      category: category ?? categoriesFor(state.config, item.path)[0]?.label ?? '', bytes: item.size };
  };
  const openDocument = (state: State, path: string): Result<Document> => {
    if (access() !== 'ready' || !live(state)) return { status: 'locked' };
    const { snapshot, upstream } = state;
    const item = state.meta.get(path);
    if (!snapshot || !upstream || !item || item.type === 'tree') return { status: 'missing' };
    const resolution = resolvePath(snapshot, path);
    if (!regular(item) || resolution.status !== 'found') return { status: 'unsupported' };
    const cached = state.documents.get(path);
    if (cached) return cached;
    const kind = displayKind(state, item);
    if (kind !== 'markdown' && kind !== 'text' && kind !== 'table') return { status: 'unsupported' };
    state.documents.set(path, { status: 'loading' });
    dispatch(state, async () => {
      const bytes = await source.blob(upstream, path, { signal: state.permit.signal });
      if (!live(state)) return;
      const preview = materializePreview(bytes, kind, path);
      if (kind === 'markdown' && headingEligible(state.config, path, 'visited') && (preview.status === 'empty' || 'value' in preview)) {
        const headings = 'value' in preview && preview.value.kind === 'markdown' ?
          preview.value.blocks.filter(block => block.role === 'heading').map(({ id, text }) => ({ id, text })) : [];
        state.headings.set(path, { source: 'visited', snapshotSha: snapshot.sha, blobSha: item.sha,
          headings });
        state.index = buildSearchIndex(state.snapshot!, state.config, { headings: state.headings });
      }
      state.documents.set(path, 'value' in preview ?
        { status: preview.status, value: { entry: toEntry(state, item), preview: preview.value } } : preview);
    }, status => state.documents.set(path, { status }));
    return { status: 'loading' };
  };
  const readBlocks = (state: State, path: string): Result<readonly Block[]> => {
    const result = openDocument(state, path);
    if (!('value' in result)) return result;
    const { preview } = result.value;
    return preview.kind === 'text' || preview.kind === 'markdown' ? { status: result.status, value: preview.blocks } : { status: 'unsupported' };
  };

  return {
    get access() { return access(); },
    get index() {
      const all = active();
      if (all.length && all.every(state => state.treeStatus.get('') === 'loading' || state.index?.coverage === 'preparing')) return 'building';
      return all.some(state => state.index?.coverage !== 'complete') ? 'partial' : 'ready';
    },
    get repositories() { return access() === 'ready' ? active().map(state => state.repo) : []; },
    get categories() {
      return access() === 'ready' ? [...new Set(active().flatMap(state => state.config.categories.map(category => category.label)))] : [];
    },
    get books() { return access() === 'ready' ? active().flatMap(state => state.shelf?.books ?? []) : []; },
    search(query, filters) {
      if (access() !== 'ready') return [];
      const all = new Map(active().filter(state => !filters.repo || filters.repo === state.repo.id)
        .map(state => [state.permit.repository.id, state]));
      const { hits } = searchIndex([...all.values()].flatMap(state => state.index ? [state.index] : []), query);
      return hits.flatMap(hit => {
        const state = all.get(hit.repositoryId);
        if (!state || !live(state) || state.snapshot?.sha !== hit.snapshotSha) return [];
        const item = resolvePath(state.snapshot, hit.path);
        const kind = hit.kind === 'heading' ? 'markdown' : hit.kind === 'unsupported' ? 'other' : hit.kind;
        if (item.status !== 'found' || (filters.kind && filters.kind !== kind)) return [];
        if (filters.category && !state.config.categories.some(category => category.label === filters.category && hit.categories.includes(category.id))) return [];
        const anchor = hit.headingId;
        const reading = anchor && state.shelf?.readings.get(hit.path);
        return [{ ...toEntry(state, item.entry, hit.label, filters.category), kind, heading: hit.heading, anchor,
          ...(anchor && reading && { reading: { ...reading, anchor } }) }];
      });
    },
    browse(repo, folder): Result<Directory> {
      if (access() !== 'ready') return { status: 'locked' };
      const state = active().find(item => item.repo.id === repo);
      if (!state) return { status: 'missing' };
      const path = folder === undefined ? '' : state.paths.get(folder);
      if (path === undefined || (path !== '' && state.meta.get(path)?.type !== 'tree')) return { status: 'missing' };
      if (path && (!state.snapshot || resolvePath(state.snapshot, path).status !== 'found')) return { status: 'missing' };
      if (state.directories.get(path) !== 'complete') {
        loadTree(state, path);
        return { status: state.treeStatus.get(path) ?? 'locked' };
      }
      const entries = (state.children.get(path) ?? []).filter(item => safeSegment(basename(item.path)))
        .sort((a, b) => Number(b.type === 'tree') - Number(a.type === 'tree') || compare(a.path, b.path))
        .map(item => toEntry(state, item));
      return !live(state) ? { status: 'locked' } : entries.length ?
        { status: 'ready', value: { title: path ? basename(path) : state.repo.label, path: path || '/', entries } } : { status: 'empty' };
    },
    document(id) {
      if (access() !== 'ready') return { status: 'locked' };
      for (const state of active()) {
        const path = state.paths.get(id);
        if (path !== undefined) return openDocument(state, path);
      }
      return { status: 'missing' };
    },
    chapter(book, edition, id) {
      if (access() !== 'ready') return { status: 'locked' };
      for (const state of active()) {
        const result = state.shelf?.chapter(book, edition, id);
        if (result && result.status !== 'missing') return result;
      }
      return { status: 'missing' };
    },
    retry() {
      if (disposed) return;
      void session.recheck().then(() => {
        sync();
        for (const state of active()) {
          for (const [path, status] of [...state.treeStatus]) {
            if (status !== 'failed' && status !== 'locked') continue;
            state.treeStatus.delete(path);
            loadTree(state, path);
          }
          for (const [path, result] of state.documents) {
            if (result.status === 'failed' || result.status === 'locked') state.documents.delete(path);
          }
        }
      }, sync);
    },
    sync,
    dispose() { disposed = true; for (const state of states.values()) drop(state); },
  };
}
