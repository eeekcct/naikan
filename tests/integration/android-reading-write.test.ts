import { expect, test } from 'bun:test';
import type { RepositoryAccess } from '../../src/core/session';
import { bindAndroidPrivateStorage, type AndroidPrivateStorageModule } from '../../src/platform/androidPrivateStorageBridge';

const position = { workId: 'sample', editionId: 'first', chapterId: 'two', anchor: 'opening' };
const target = { accountId: 1, repositoryId: 12 };

function fixture() {
  const calls: unknown[] = [];
  const noop = () => {};
  let ack = true;
  const bridge = {
    isUnlocked: noop, readPendingPurge: noop, readPurgeRecovery: noop, readSession: noop,
    writeSession: noop, closeForLogout: noop, beginPurge: noop, finishPurge: noop,
    verifyPurge: noop, clearPurge: noop, readPositions: noop, readSize: noop,
    reserveCache: noop, appendCache: noop, startCache: noop, cacheResult: noop, takeCache: noop, cancelCache: noop,
    savePosition(...args: Parameters<AndroidPrivateStorageModule['savePosition']>) { calls.push(args); return ack; },
    saveSize(...args: Parameters<AndroidPrivateStorageModule['saveSize']>) { calls.push(args); return ack; },
  } as unknown as AndroidPrivateStorageModule;
  const cancel = new AbortController();
  const permit: RepositoryAccess = { accountId: 1, repository: { id: 12, owner: 'synthetic', name: 'sample', defaultBranch: 'main' },
    sessionGeneration: 5, tokenGeneration: 6, expiresAt: 4321.5, signal: cancel.signal,
    assert() { if (cancel.signal.aborted) throw new Error('synthetic denial'); } };
  return { calls, cancel, permit, storage: bindAndroidPrivateStorage(bridge).reading, refuse() { ack = false; } };
}

test('Android reader writes carry the selected scope, token generation and conservative elapsed deadline', () => {
  const { calls, permit, storage, refuse } = fixture();
  expect(storage.savePosition(target, position, permit)).toBe(true);
  expect(storage.saveSize(target.accountId, 26, permit)).toBe(true);
  expect(calls).toEqual([[1, 12, 'sample', 'first', 'two', 'opening', 6, 4321], [1, 12, 26, 6, 4321]]);
  refuse();
  expect(() => storage.savePosition(target, position, permit)).toThrow();
  expect(() => storage.saveSize(target.accountId, 26, permit)).toThrow();
});

test('Android reader writes do not cross the bridge with missing, mismatched or revoked grants', () => {
  const { calls, cancel, permit, storage } = fixture();
  const undated = { ...permit, expiresAt: undefined };
  expect(() => storage.savePosition(target, position, undated)).toThrow();
  expect(() => storage.saveSize(target.accountId, 26, undated)).toThrow();
  expect(() => storage.savePosition({ ...target, repositoryId: 13 }, position, permit)).toThrow();
  expect(() => storage.saveSize(2, 26, permit)).toThrow();
  cancel.abort();
  expect(() => storage.savePosition(target, position, permit)).toThrow();
  expect(() => storage.saveSize(target.accountId, 26, permit)).toThrow();
  expect(calls).toEqual([]);
});
