import {GitHubError, type GitHubGetOptions, GitHubTransport, jsonPayload, object, validId} from './githubTransport';

export interface GitHubRepository { readonly id: number; readonly owner: string; readonly name: string; readonly defaultBranch: string }
export interface EligibleInventory { readonly accountId: number; readonly repositories: ReadonlyMap<number, GitHubRepository> }
export const sameRepository = (left: GitHubRepository, right: GitHubRepository) => left.id === right.id && left.owner === right.owner && left.name === right.name && left.defaultBranch === right.defaultBranch;
export const repositoryPath = (repo: GitHubRepository) => `/repos/${repo.owner}/${repo.name}`;
function bad(): never { throw new GitHubError('invalid-response'); }

function nextPage(header: string | null, path: string, current: number): boolean {
  if (!header) return false;
  if (header.length > 8192) return bad();
  let next = false;
  for (const entry of header.split(',')) {
    const match = /^\s*<([^<>\s]+)>\s*;\s*rel="(next|prev|first|last)"\s*$/.exec(entry);
    if (!match) return bad();
    if (match[2] !== 'next') continue;
    if (next || !match[1].startsWith('https://api.github.com/')) return bad();
    let url: URL;
    try { url = new URL(match[1]); } catch { return bad(); }
    const params = url.searchParams;
    if (url.origin !== 'https://api.github.com' || url.username || url.password || url.pathname !== path || url.hash || ![`${path}?per_page=100&page=${current + 1}`, `${path}?page=${current + 1}&per_page=100`].includes(match[1].slice('https://api.github.com'.length)) || params.get('page') !== String(current + 1)) return bad();
    next = true;
  }
  return next;
}

export async function readEligibleInventory(transport: GitHubTransport, token: string, options: GitHubGetOptions): Promise<EligibleInventory> {
  let requests = 0;
  const get = (path: string) => {
    if (++requests > 100) throw new GitHubError('limit');
    return transport.get(path, token, options);
  };
  const user = object(jsonPayload(await get('/user')));
  if (!validId(user.id)) return bad();
  const accountId = user.id;
  async function* pages(path: string, key: 'installations' | 'repositories') {
    let count = 0;
    let expected: number | undefined;
    for (let page = 1; ; page++) {
      const result = await get(`${path}?per_page=100&page=${page}`);
      const response = object(jsonPayload(result));
      const rows = response[key];
      const total = response.total_count;
      if (!Array.isArray(rows) || rows.length > 100 || typeof total !== 'number' || !Number.isSafeInteger(total) || total < 0 || (expected !== undefined && total !== expected)) return bad();
      expected = total;
      count += rows.length;
      const next = nextPage(result.link, path, page);
      if (count > total || (next ? count >= total || rows.length === 0 : count !== total)) return bad();
      for (const row of rows) yield object(row);
      if (!next) return;
    }
  }
  const installations: number[] = [];
  const scanned = new Set<number>();
  // The endpoint is scoped by the GitHub App that issued this user token, not an arbitrary App ID.
  for await (const installation of pages('/user/installations', 'installations')) {
    const {id, repository_selection, suspended_at, target_type, target_id, account} = installation;
    if (!validId(id) || scanned.has(id)) return bad();
    scanned.add(id);
    if (repository_selection !== 'selected' || suspended_at !== null || (target_type !== 'User' && target_type !== 'Organization')) continue;
    if (!account || typeof account !== 'object' || Array.isArray(account)) continue;
    const owner = account as Record<string, unknown>;
    if (!validId(target_id) || owner.id !== target_id || owner.type !== target_type || (target_type === 'User' && target_id !== accountId)) continue;
    installations.push(id);
  }
  const repositories = new Map<number, GitHubRepository>();
  const denied = new Set<number>();
  for (const installation of installations) {
    const seen = new Set<number>();
    for await (const repo of pages(`/user/installations/${installation}/repositories`, 'repositories')) {
      if (!validId(repo.id) || seen.has(repo.id)) return bad();
      seen.add(repo.id);
      const permissions = repo.permissions;
      if (!permissions || typeof permissions !== 'object' || (permissions as Record<string, unknown>).pull !== true) { denied.add(repo.id); continue; }
      const owner = object(repo.owner).login;
      if (typeof owner !== 'string' || !/^[A-Za-z0-9-]{1,100}$/.test(owner) || typeof repo.name !== 'string' || !/^[A-Za-z0-9_.-]{1,100}$/.test(repo.name) || repo.name === '.' || repo.name === '..' || typeof repo.default_branch !== 'string' || repo.default_branch.length === 0 || repo.default_branch.length > 512 || /[\u0000-\u0020\u007f\\]/.test(repo.default_branch) || repo.default_branch === '.' || repo.default_branch === '..') return bad();
      const result = Object.freeze({id: repo.id, owner, name: repo.name, defaultBranch: repo.default_branch});
      const previous = repositories.get(repo.id);
      if (previous && !sameRepository(previous, result)) return bad();
      repositories.set(repo.id, result);
    }
  }
  for (const id of denied) repositories.delete(id);
  return {accountId, repositories};
}
