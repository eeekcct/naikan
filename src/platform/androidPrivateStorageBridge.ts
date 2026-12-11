import { validId } from '../core/githubTransport';
import { anchorLimit, positionLimit, type ReadingPersistence, type SavedPosition } from '../integration/reading-persistence';
import type { AndroidPrivateStoragePort } from './androidSessionStorage';
import { createAndroidContentCache, type AndroidCacheModule } from './androidContentCache';
import type { AndroidLifecycleModule } from './androidLifecycle';
import type { RepositoryContentCache } from '../core/githubRepository';
import type { RepositoryAccess } from '../core/session';
import { checkRecordSize, safeRecord, storageFailure as fail } from './sessionStorageCodec';

export interface AndroidPrivateStorageModule extends Omit<AndroidPrivateStoragePort, 'readPurgeRecovery' | 'writeSession'>,
  AndroidCacheModule, AndroidLifecycleModule {
  elapsedRealtime(): number;
  readPurgeRecovery(): Promise<unknown>;
  writeSession(accountId: number, record: string): Promise<unknown>;
  readPositions(accountId: number, repositoryId: number): unknown;
  savePosition(accountId: number, repositoryId: number, work: string, edition: string, chapter: string, anchor: string,
    generation: number, deadline: number): unknown;
  readSize(accountId: number): unknown;
  saveSize(accountId: number, repositoryId: number, size: number, generation: number, deadline: number): unknown;
}

const prefix = '~'; // Inert text across Expo JNI; never raw bridge token strings or ByteArray.
const recordLimit = 2048;
const unframe = (wire: unknown, limit: number): string => {
  if (typeof wire !== 'string' || wire.length > limit + 1 || !wire.startsWith(prefix)) return fail();
  return wire.slice(1);
};
const configId = /^[a-z0-9-]{1,64}$/;
const validConfigId = (field: unknown): field is string => typeof field === 'string' && configId.test(field);
const validSize = (value: unknown): value is number => value === 16 || value === 19 || value === 22 || value === 26 || value === 30;

function writeLease(permit: RepositoryAccess, accountId: number, repositoryId: number) {
  permit.assert();
  const generation = permit.tokenGeneration;
  const deadline = Math.floor(permit.expiresAt ?? NaN);
  if (permit.signal.aborted || permit.accountId !== accountId || permit.repository.id !== repositoryId ||
      !validId(accountId) || !validId(repositoryId) || !validId(generation) || !validId(deadline)) return fail();
  return { generation, deadline };
}

function decodePositions(wire: unknown): SavedPosition[] {
  const parsed: unknown = JSON.parse(unframe(wire, 384 * 1024));
  if (!Array.isArray(parsed) || parsed.length > positionLimit) return fail();
  const saved: SavedPosition[] = [];
  const identities = new Set<string>();
  let previousOrder = 0;
  for (const row of parsed) {
    if (!Array.isArray(row) || row.length !== 5) return fail();
    const [workId, editionId, chapterId, anchor, order]: unknown[] = row;
    if (!validConfigId(workId) || !validConfigId(editionId) || !validConfigId(chapterId) ||
        typeof anchor !== 'string' || anchor.length > anchorLimit || !validId(order) || order <= previousOrder) return fail();
    const identity = `${workId}/${editionId}`;
    if (identities.has(identity)) return fail();
    identities.add(identity);
    previousOrder = order;
    saved.push({ workId, editionId, chapterId, anchor, order });
  }
  return saved;
}

export function bindAndroidPrivateStorage(bridge: AndroidPrivateStorageModule): AndroidPrivateStoragePort & {
  reading: ReadingPersistence; cache: RepositoryContentCache;
} {
  const required = ['isUnlocked', 'readPendingPurge', 'readPurgeRecovery', 'readSession', 'writeSession', 'closeForLogout',
    'beginPurge', 'finishPurge', 'verifyPurge', 'clearPurge', 'readPositions', 'savePosition', 'readSize', 'saveSize'] as const;
  if (required.some(key => typeof bridge[key] !== 'function')) return fail();
  return {
    isUnlocked: () => bridge.isUnlocked(),
    async readSession() {
      const wire = await bridge.readSession();
      if (wire === null) return null;
      const value = unframe(wire, recordLimit);
      checkRecordSize(value);
      return value;
    },
    async writeSession(record) {
      checkRecordSize(record);
      return bridge.writeSession(safeRecord(JSON.parse(record)).accountId, prefix + record);
    },
    readPendingPurge: () => bridge.readPendingPurge(),
    closeForLogout: account => bridge.closeForLogout(account) === true,
    readPurgeRecovery: () => bridge.readPurgeRecovery(),
    beginPurge: (account, repo) => bridge.beginPurge(account, repo),
    finishPurge: () => bridge.finishPurge(),
    verifyPurge: () => bridge.verifyPurge(),
    clearPurge: () => bridge.clearPurge(),
    cache: createAndroidContentCache(bridge),
    reading: {
      loadPositions: ({ accountId, repositoryId }) => decodePositions(bridge.readPositions(accountId, repositoryId)),
      savePosition({ accountId, repositoryId }, { workId, editionId, chapterId, anchor }, permit) {
        const { generation, deadline } = writeLease(permit, accountId, repositoryId);
        if (bridge.savePosition(accountId, repositoryId, workId, editionId, chapterId, anchor, generation, deadline) !== true) return fail();
        return true;
      },
      loadSize(accountId) {
        const result = bridge.readSize(accountId);
        if (result === null) return undefined;
        if (!validSize(result)) return fail();
        return result;
      },
      saveSize(accountId, size, permit) {
        const repositoryId = permit.repository.id;
        const { generation, deadline } = writeLease(permit, accountId, repositoryId);
        if (!validSize(size) || bridge.saveSize(accountId, repositoryId, size, generation, deadline) !== true) return fail();
        return true;
      },
    },
  };
}
