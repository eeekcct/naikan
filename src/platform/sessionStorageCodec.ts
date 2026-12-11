import {validClientId, validPair} from '../core/githubDevice';
import {GitHubError, validId} from '../core/githubTransport';
import type {PurgeMarker, SessionRecord} from '../core/session';

// Match the native credential bound; never split a session across records.
const MAX_RECORD_BYTES = 2048;
export const storageFailure = (): never => { throw new GitHubError('storage'); };
const object = (value: unknown): Record<string, unknown> => {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return storageFailure();
  return value as Record<string, unknown>;
};

export function safeMarker(value: unknown): PurgeMarker {
  const {accountId, repositoryId} = object(value);
  if (!validId(accountId) || (repositoryId !== undefined && !validId(repositoryId))) return storageFailure();
  return repositoryId === undefined ? {accountId} : {accountId, repositoryId};
}

export function safeRecord(value: unknown): SessionRecord {
  const {phase, clientId, accountId, generation, repositoryIds, pair, marker} = object(value);
  if (!validClientId(clientId) || !validId(accountId) || !validId(generation) || !Array.isArray(repositoryIds)) return storageFailure();
  const ids = Array.from(repositoryIds, (id: unknown) => validId(id) ? id : storageFailure());
  if (new Set(ids).size !== ids.length) return storageFailure();
  const identity = {clientId, accountId, generation, repositoryIds: ids};
  if (phase === 'refreshing') return {...identity, phase};
  if (phase === 'ready' && validPair(pair)) {
    const {accessToken, refreshToken, issuedAt, accessExpiresAt, refreshExpiresAt} = pair;
    return {...identity, phase, pair: {accessToken, refreshToken, issuedAt, accessExpiresAt, refreshExpiresAt}};
  }
  if (phase === 'purging') {
    const pending = safeMarker(marker);
    if (pending.accountId === accountId) return {...identity, phase, marker: pending};
  }
  return storageFailure();
}

export function checkRecordSize(value: string) {
  // Every field in the supported record grammar is ASCII.
  if (value.length > MAX_RECORD_BYTES || /[^\x20-\x7e]/.test(value)) storageFailure();
}

export const sameMarker = (a: PurgeMarker | null, b: PurgeMarker) => a?.accountId === b.accountId && a.repositoryId === b.repositoryId;
