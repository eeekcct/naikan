import {repositoryPath, sameRepository} from './githubInventory';
import {GITHUB_RAW, GitHubError, jsonPayload, object, safeEtag, type GitHubGetOptions} from './githubTransport';
import {GitHubSession, type RepositoryAccess} from './session';

export interface RepositorySnapshot { readonly repositoryId: number; readonly commitSha: string; readonly treeSha: string }
export interface TreeEntry { readonly path: string; readonly mode: string; readonly type: 'tree' | 'blob' | 'commit'; readonly sha: string; readonly size?: number }
export type TreeResult = { readonly kind: 'ready'; readonly recursive: boolean; readonly entries: readonly TreeEntry[] } | { readonly kind: 'limit' };
export interface CachedRepresentation { readonly etag: string; readonly bytes: Uint8Array }
/** Keep data account/repository scoped, privately budgeted, and recheck the permit inside the storage transaction. */
export interface RepositoryContentCache {
  read(key: string, access: RepositoryAccess, request?: CacheRequest): Promise<CachedRepresentation | null>;
  write(key: string, representation: CachedRepresentation, access: RepositoryAccess, request?: CacheRequest): Promise<void>;
}
export type ContentRequest = Pick<GitHubGetOptions, 'prefetch' | 'signal' | 'deadline'>;
export type CacheRequest = Pick<ContentRequest, 'signal' | 'deadline'> & { readonly size: number };
interface InternalSnapshot { permit: RepositoryAccess; entries: Map<string, TreeEntry>; directories: Map<string, readonly TreeEntry[]> }
const SHA = /^(?:[0-9a-f]{40}|[0-9a-f]{64})$/;
const MiB = 1_048_576;
const validPath = (path: unknown): path is string => typeof path === 'string' && path.length <= 4096 && !/[\u0000-\u001f\u007f\\]/.test(path) && path.split('/').every(segment => segment && segment !== '.' && segment !== '..');
const malformed = (): never => { throw new GitHubError('invalid-response'); };
function parseTreeEntry(value: unknown, recursive: boolean): TreeEntry {
  const {path, mode, type, sha, size} = object(value);
  if (!validPath(path) || (!recursive && path.includes('/')) || typeof mode !== 'string' || typeof sha !== 'string' || !SHA.test(sha)) return malformed();
  if (type === 'blob' && (mode === '100644' || mode === '100755' || mode === '120000')) {
    if (typeof size !== 'number' || !Number.isSafeInteger(size) || size < 0) return malformed();
    return Object.freeze({path, mode, type, sha, size});
  }
  if ((type === 'tree' && mode === '040000') || (type === 'commit' && mode === '160000')) return Object.freeze({path, mode, type, sha});
  return malformed();
}
function maxBlob(entry: TreeEntry, path: string): number {
  if (entry.type !== 'blob' || (entry.mode !== '100644' && entry.mode !== '100755')) throw new GitHubError('unsupported');
  if (path === 'naikan.json') return 64 * 1024;
  const ext = path.slice(path.lastIndexOf('.') + 1).toLowerCase();
  if (!path.includes('.')) throw new GitHubError('unsupported');
  if (['md', 'markdown', 'txt'].includes(ext)) return 2 * MiB;
  if (['csv', 'tsv'].includes(ext)) return 5 * MiB;
  if (['png', 'jpg', 'jpeg'].includes(ext)) return 10 * MiB;
  throw new GitHubError('unsupported');
}

export class GitHubRepositorySource {
  private readonly snapshots = new WeakMap<RepositorySnapshot, InternalSnapshot>();
  constructor(private readonly session: GitHubSession, private readonly cache?: RepositoryContentCache) {}

  async resolve(repositoryId: number, options: ContentRequest = {}): Promise<RepositorySnapshot> {
    const permit = this.session.access(repositoryId);
    await this.identify(permit, options);
    const branch = encodeURIComponent(permit.repository.defaultBranch);
    const prefix = repositoryPath(permit.repository);
    let response;
    try { response = await this.session.repositoryGet(repositoryId, `${prefix}/branches/${branch}`, options); }
    catch (error) {
      // An empty Git repository has no branches. Only accept this after a separate fixed query
      // identifies it as empty, rather than interpreting an access-denied 404 as empty.
      throw error;
    }
    const branchData = object(jsonPayload(response));
    const commit = object(branchData.commit);
    const treeSha = object(object(commit.commit).tree).sha;
    if (branchData.name !== permit.repository.defaultBranch || typeof commit.sha !== 'string' || !SHA.test(commit.sha) || typeof treeSha !== 'string' || !SHA.test(treeSha)) await this.mismatch(repositoryId);
    await this.identify(permit, options);
    permit.assert();
    const snapshot = Object.freeze({repositoryId, commitSha: commit.sha as string, treeSha: treeSha as string});
    this.snapshots.set(snapshot, {permit, entries: new Map(), directories: new Map()});
    return snapshot;
  }

  async tree(snapshot: RepositorySnapshot, directory = '', options: ContentRequest & {recursive?: boolean} = {}): Promise<TreeResult> {
    const {permit, entries, directories} = this.active(snapshot);
    const sha = directory === '' ? snapshot.treeSha : entries.get(directory)?.type === 'tree' ? entries.get(directory)?.sha : undefined;
    if (!sha) throw new GitHubError('denied');
    const cached = directories.get(directory);
    if (cached && !options.recursive) { permit.assert(); return {kind: 'ready', recursive: false, entries: cached}; }
    await this.identify(permit, options);
    const {recursive: wantsRecursive, ...request} = options;
    let recursive = wantsRecursive === true;
    let result = await this.loadTree(permit, sha, recursive, request);
    if (result.kind === 'limit' && recursive) {
      recursive = false;
      result = await this.loadTree(permit, sha, false, request);
    }
    await this.identify(permit, options);
    permit.assert();
    if (result.kind === 'limit') return result;
    const returned = result.entries.map(entry => Object.freeze({...entry, path: directory ? `${directory}/${entry.path}` : entry.path}));
    const unique = new Map<string, TreeEntry>();
    for (const entry of returned) {
      if (unique.has(entry.path)) return malformed();
      const old = entries.get(entry.path);
      if (old && (old.sha !== entry.sha || old.mode !== entry.mode || old.size !== entry.size)) return this.mismatch(permit.repository.id);
      unique.set(entry.path, entry);
    }
    if (recursive) for (const entry of returned) {
      const separator = entry.path.lastIndexOf('/');
      if (separator > directory.length && unique.get(entry.path.slice(0, separator))?.type !== 'tree') return malformed();
    }
    const frozen = Object.freeze(returned);
    for (const [path, entry] of unique) entries.set(path, entry);
    if (!recursive) directories.set(directory, frozen);
    return {kind: 'ready', recursive, entries: frozen};
  }

  async blob(snapshot: RepositorySnapshot, path: string, options: ContentRequest = {}): Promise<Uint8Array> {
    const {permit, entries} = this.active(snapshot);
    const entry = entries.get(path);
    if (!entry) throw new GitHubError('denied');
    const maxBytes = maxBlob(entry, path);
    const size = entry.size!;
    if (size > maxBytes) throw new GitHubError('limit');
    await this.identify(permit, options);
    const key = `${permit.accountId}/${permit.repository.id}/${snapshot.commitSha}/${entry.sha}/${GITHUB_RAW}`;
    permit.assert();
    const cacheRequest = { size, signal: options.signal, deadline: options.deadline };
    const stored = await this.cache?.read(key, permit, cacheRequest);
    permit.assert();
    const cached = stored && safeEtag(stored.etag) && stored.bytes.byteLength === size ? stored : undefined;
    const payload = await this.session.repositoryGet(permit.repository.id, `${repositoryPath(permit.repository)}/git/blobs/${entry.sha}`, {...options, maxBytes: size, accept: GITHUB_RAW, ...(cached ? {etag: cached.etag} : {})});
    await this.identify(permit, options);
    permit.assert();
    if (options.signal?.aborted) throw new GitHubError('cancelled');
    if (payload.status === 304) {
      if (!cached) return malformed();
      return cached.bytes.slice();
    }
    if (payload.bytes.byteLength !== size) return malformed();
    if (this.cache && safeEtag(payload.etag)) {
      const cache = this.cache;
      const record = {etag: payload.etag, bytes: payload.bytes.slice()};
      await this.session.commitRepositoryData(permit, () => cache.write(key, record, permit, cacheRequest));
    }
    permit.assert();
    if (options.signal?.aborted) throw new GitHubError('cancelled');
    return payload.bytes;
  }

  private active(snapshot: RepositorySnapshot) {
    const active = this.snapshots.get(snapshot);
    if (!active) throw new GitHubError('denied');
    active.permit.assert();
    return active;
  }
  private async identify(permit: RepositoryAccess, options: ContentRequest) {
    permit.assert();
    const expected = permit.repository;
    const actual = object(jsonPayload(await this.session.repositoryGet(expected.id, repositoryPath(expected), options)));
    permit.assert();
    const owner = actual.owner && typeof actual.owner === 'object' ? (actual.owner as Record<string, unknown>).login : undefined;
    if (actual.id !== expected.id || owner !== expected.owner || actual.name !== expected.name || actual.default_branch !== expected.defaultBranch || !sameRepository(this.session.access(expected.id).repository, expected)) await this.mismatch(expected.id);
  }
  private async mismatch(id: number): Promise<never> {
    await this.session.invalidateRepository(id);
    throw new GitHubError('identity');
  }
  private async loadTree(permit: RepositoryAccess, sha: string, recursive: boolean, options: ContentRequest): Promise<TreeResult> {
    permit.assert();
    const path = `${repositoryPath(permit.repository)}/git/trees/${sha}${recursive ? '?recursive=1' : ''}`;
    try {
      const payload = await this.session.repositoryGet(permit.repository.id, path, options);
      permit.assert();
      const data = object(jsonPayload(payload));
      if (data.sha !== sha) await this.mismatch(permit.repository.id);
      if (data.truncated === true) return {kind: 'limit'};
      if (data.truncated !== false || !Array.isArray(data.tree)) return malformed();
      return {kind: 'ready', recursive, entries: data.tree.map(record => parseTreeEntry(record, recursive))};
    } catch (error) {
      if (error instanceof GitHubError && error.code === 'limit') return {kind: 'limit'};
      throw error;
    }
  }
}
