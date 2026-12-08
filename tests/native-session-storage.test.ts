import {expect, test} from 'bun:test';
import type {PurgeMarker, SessionRecord} from '../src/core/session';
import {createSecureSessionStorage, type InstallBoundary, type PrivateDataPurger, type SecureStoreRecords} from '../src/platform/secureSessionStorage';
import {createNativeSessionStorage} from '../src/platform/sessionStorage';

const ready: SessionRecord = {phase: 'ready', accountId: 2, generation: 1, clientId: 'sample', repositoryIds: [12, 13], pair: {
  accessToken: 'ghu_' + 'fixture', refreshToken: 'ghr_' + 'fixture', issuedAt: 1, accessExpiresAt: 2, refreshExpiresAt: 3,
}};

function fixture() {
  const items = new Map<string, string>();
  const events: string[] = [];
  let installed = true;
  let unlocked = true;
  let discardWrites = false;
  let verified = true;
  const records: SecureStoreRecords = {
    async get(key) { return items.get(key) ?? null; },
    async set(key, value) { if (!discardWrites) items.set(key, value); },
    async remove(key) { items.delete(key); },
  };
  const installation: InstallBoundary = {
    async hasStamp() { return installed; },
    async writeStamp() { events.push('stamp'); installed = true; },
    async isUnlocked() { return unlocked; },
  };
  const data: PrivateDataPurger = {
    async purge(marker) { events.push(`purge:${marker.accountId}:${marker.repositoryId ?? 'all'}`); },
    async verify(marker) { events.push(`verify:${marker.accountId}:${marker.repositoryId ?? 'all'}`); return verified; },
    async purgeInstallation() { events.push('reset'); },
    async verifyInstallation() { return verified; },
  };
  const create = () => createSecureSessionStorage(records, installation, data);
  return {create, records, installation, data, items, events, fresh: () => { installed = false; }, lock: () => { unlocked = false; },
    discardWrites: () => { discardWrites = true; }, unverified: () => { verified = false; }};
}

test('one atomic item stores both credentials and refreshing replaces it without tokens', async () => {
  const {create, items} = fixture();
  const store = create();
  await store.writeSession(ready);
  expect(items.size).toBe(1);
  expect(await create().readSession()).toEqual(ready);
  await store.writeSession({...ready, phase: 'refreshing'});
  expect(items.size).toBe(1);
  expect([...items.values()][0]).not.toContain('fixture');
  expect(await create().readSession()).toEqual({phase: 'refreshing', accountId: 2, generation: 1, clientId: 'sample', repositoryIds: [12, 13]});
});

test('partial purge preserves the session and survives adapter restart until verified', async () => {
  const {create, events} = fixture();
  const marker = {accountId: 2, repositoryId: 12};
  await create().writeSession(ready);
  await create().writePurge(marker);
  const restarted = create();
  expect(await restarted.readPurge()).toEqual(marker);
  await expect(restarted.clearPurge()).rejects.toThrow('storage');
  await restarted.purgeData(marker);
  expect(await restarted.verifyPurged(marker)).toBe(true);
  await restarted.clearPurge();
  expect(await create().readPurge()).toBeNull();
  expect(await create().readSession()).toEqual(ready);
  expect(events).toEqual(['purge:2:12', 'verify:2:12']);
});

test('full purge erases credentials and retains the journal on unverified deletion', async () => {
  const {create, unverified} = fixture();
  const store = create();
  const marker = {accountId: 2};
  await store.writeSession(ready);
  await expect(store.purgeData(marker)).rejects.toThrow('storage');
  await store.writePurge(marker);
  await store.purgeData(marker);
  unverified();
  expect(await store.verifyPurged(marker)).toBe(false);
  await expect(store.clearPurge()).rejects.toThrow('storage');
  expect(await create().readPurge()).toEqual(marker);
  expect(await create().readSession()).toBeNull();
});

test('a full purge for a different account does not remove its credentials', async () => {
  const {create} = fixture();
  const store = create();
  const marker = {accountId: 99};
  await store.writeSession(ready);
  await store.writePurge(marker);
  await store.purgeData(marker);
  expect(await store.verifyPurged(marker)).toBe(true);
  expect(await store.readSession()).toEqual(ready);
});

test('the journal cannot be replaced by an unrelated target', async () => {
  const {create} = fixture();
  const store = create();
  const marker: PurgeMarker = {accountId: 2, repositoryId: 12};
  await store.writePurge(marker);
  await expect(store.writePurge({accountId: 2, repositoryId: 13})).rejects.toThrow('storage');
  expect(await store.readPurge()).toEqual(marker);
  await store.writePurge({accountId: 2});
  expect(await store.readPurge()).toEqual({accountId: 2});
});

test('missing installation stamp purges residual secure records and private data before stamping', async () => {
  const {create, fresh, events, items} = fixture();
  await create().writeSession(ready);
  await create().writePurge({accountId: 2});
  fresh();
  expect(await create().readSession()).toBeNull();
  expect(items.size).toBe(0);
  expect(events).toEqual(['reset', 'stamp']);
});

test('locked device, malformed records, missing write readback and oversized sessions fail closed', async () => {
  const {create, lock} = fixture();
  const store = create();
  await store.writeSession(ready);
  lock();
  await expect(store.readSession()).rejects.toThrow('storage');
  const corrupt = fixture();
  await corrupt.create().writeSession(ready);
  for (const key of corrupt.items.keys()) corrupt.items.set(key, '{"sensitive":"diagnostic"}');
  await expect(corrupt.create().readSession()).rejects.toThrow('storage');
  const lost = fixture();
  lost.discardWrites();
  await expect(lost.create().writeSession(ready)).rejects.toThrow('storage');
  await expect(fixture().create().writeSession({...ready, repositoryIds: Array.from({length: 1000}, (_, i) => i + 1)})).rejects.toThrow('storage');
});

test('generic platform resolution never constructs the native store', async () => {
  const {installation, data} = fixture();
  await expect(createNativeSessionStorage(installation, data).readSession()).rejects.toThrow('unsupported');
});
