import {GitHubSession, type SessionStorage, type SessionRecord, type PurgeMarker} from '../../src/core/session';
import {GitHubTransport, type GitHubFetch} from '../../src/core/githubTransport';
import {clock, json} from './helpers';

export const initialPair = {accessToken: 'ghu_first', refreshToken: 'ghr_first', issuedAt: 1_800_000_000_000, accessExpiresAt: 1_800_003_600_000, refreshExpiresAt: 1_800_007_200_000};
export function setupStorage() {
  let record: SessionRecord | null = null;
  let marker: PurgeMarker | null = null;
  const events: string[] = [];
  const storage: SessionStorage = {
    async readSession() { events.push('read-session'); return record; },
    async writeSession(value) { events.push(value.phase); record = value; },
    async readPurge() { events.push('read-purge'); return marker; },
    async writePurge(value) { events.push('mark'); marker = value; },
    async clearPurge() { events.push('clear'); marker = null; },
    async purgeData(value) { events.push(`purge:${value.repositoryId ?? 'all'}`); if (value.repositoryId === undefined) record = null; },
    async verifyPurged(value) { events.push('verify'); return value.repositoryId !== undefined || !record; },
  };
  return {storage, events, record: () => record, marker: () => marker};
}
export const repo = {id: 4, name: 'fixture', owner: {login: 'sample-owner'}, default_branch: 'main', permissions: {pull: true}};
export const inventory = (url: string, repositories = [repo], accountId = 7): Response | undefined => {
  if (url.endsWith('/user')) return json({id: accountId});
  if (url.includes('/installations/')) return json({total_count: repositories.length, repositories});
  if (url.includes('/installations?')) return json({total_count: 1, installations: [{id: 9, repository_selection: 'selected', suspended_at: null, target_type: 'User', target_id: accountId, account: {id: accountId, type: 'User'}}]});
};
export async function fixture(handler: GitHubFetch = async url => inventory(url) ?? new Response('ok'), store = setupStorage(), time = clock()) {
  const session = new GitHubSession(new GitHubTransport(handler, time), store.storage);
  await session.startup();
  await session.connect({clientId: 'Iv1.synthetic', pair: initialPair});
  return {session, store, time};
}
