import {expect, test} from 'bun:test';
import {createNativeApplication} from '../src/application/native-runtime';
import {GitHubSession, type SessionRecord} from '../src/core/session';
import {GitHubTransport} from '../src/core/githubTransport';
import {createAndroidSessionStorage, type AndroidPrivateStoragePort} from '../src/platform/androidSessionStorage';
import {clock, deferred} from './auth/helpers';
import {initialPair, inventory, repo} from './auth/sessionFixtures';

const ready: SessionRecord = { phase: 'ready', clientId: 'Iv1.synthetic', accountId: 7, generation: 1, repositoryIds: [4], pair: initialPair };
const account = {accountId: 7};
const repository = {...account, repositoryId: 4};

/** Durable state is shared across owners; native verification is not. No platform APIs or I/O. */
function fixture() {
  const disk = {session: JSON.stringify(ready) as string | null, pending: null as [number, number] | null, fence: false,
    files: new Set(['7/4', '7/4.stage', '7/23', '12/4'])};
  const events: string[] = [];
  let unlocked: unknown = true;
  let awaitingLogout: number | undefined;
  let fault: 'finish' | 'verify' | 'clear' | 'clear-unlinked' | 'begin-unpublished' | 'begin-fenced' | undefined;
  let repositories = [repo];
  const transport = new GitHubTransport(async url => { events.push('request'); return inventory(url, repositories) ?? new Response(null, {status: 500}); }, clock());
  function port(): AndroidPrivateStoragePort {
    let verified = false;
    const pending = () => {
      if (disk.fence) throw new Error('fixture private diagnostic');
      return disk.pending;
    };
    const scopedFiles = () => {
      const scope = pending();
      if (!scope) throw new Error('missing scope');
      const [a, r] = scope;
      return [...disk.files].filter(name => r === 0 ? name.startsWith(`${a}/`) : name === `${a}/${r}` || name.startsWith(`${a}/${r}.`));
    };
    return {
      async isUnlocked() { return unlocked; },
      closeForLogout(accountId) { awaitingLogout = accountId; return true; },
      async readSession() { events.push('read-session'); if (awaitingLogout !== undefined || pending()) throw new Error('pending'); return disk.session; },
      async writeSession(value) { events.push('write-session'); if (pending()) throw new Error('pending'); disk.session = value; return true; },
      async readPendingPurge() {
        events.push('read-purge');
        if (awaitingLogout !== undefined) throw new Error('process closed before journal');
        return pending();
      },
      async beginPurge(a, r) {
        events.push('begin');
        if (awaitingLogout !== undefined && (a !== awaitingLogout || r !== 0)) throw new Error('scope mismatch');
        const previous = pending();
        if (previous && (previous[0] !== a || (r !== 0 && previous[1] !== r))) throw new Error('scope mismatch');
        if (fault === 'begin-fenced') { disk.fence = true; throw new Error('fixture private diagnostic'); }
        if (fault === 'begin-unpublished') throw new Error('fixture private diagnostic');
        verified = false;
        disk.pending = [a, r];
        awaitingLogout = undefined;
        return true;
      },
      async finishPurge() {
        events.push('finish');
        if (fault === 'finish') throw new Error('fixture private diagnostic');
        verified = false;
        for (const item of scopedFiles()) disk.files.delete(item);
        if (disk.pending?.[1] === 0) disk.session = null;
        return true;
      },
      async verifyPurge() {
        events.push('verify');
        verified = scopedFiles().length === 0 && (disk.pending?.[1] !== 0 || disk.session === null);
        return verified && fault !== 'verify';
      },
      async clearPurge() {
        events.push('clear');
        if (!verified || !pending() || scopedFiles().length || fault === 'clear') throw new Error('fixture private diagnostic');
        verified = false;
        disk.pending = null;
        if (fault === 'clear-unlinked') throw new Error('fixture private diagnostic');
        return true;
      },
    };
  }
  return {disk, events, port, makeSession: () => new GitHubSession(transport, createAndroidSessionStorage(port())),
    lock(value: unknown) { unlocked = value; }, fail(value: typeof fault) { fault = value; }, removeRepository() { repositories = []; }};
}

test('locked startup rejects before any journal, credential or inventory read', async () => {
  const f = fixture();
  f.lock(false);
  const session = f.makeSession();
  await expect(session.startup()).rejects.toThrow('storage');
  expect(session.status).toBe('locked');
  expect(f.events).toEqual([]);
  await expect(session.connect({clientId: ready.clientId, pair: initialPair})).rejects.toThrow('locked');
  f.lock(true);
  await session.startup();
  expect(session.status).toBe('authorized');
  expect(f.events.indexOf('read-purge')).toBeLessThan(f.events.indexOf('read-session'));
  expect(f.events.indexOf('read-session')).toBeLessThan(f.events.indexOf('request'));
});

for (const phase of ['finish', 'verify', 'clear'] as const) {
  test(`restart retries ${phase} failure before reading credentials or contacting inventory`, async () => {
    const f = fixture();
    const first = f.makeSession();
    await first.startup();
    const permit = first.access(4);
    f.fail(phase);
    await expect(first.logout()).rejects.toThrow('storage');
    expect(first.status).toBe('locked');
    expect(() => permit.assert()).toThrow('locked');
    expect(f.disk.pending).toEqual([7, 0]);

    f.events.length = 0;
    const restarted = f.makeSession();
    await expect(restarted.startup()).rejects.toThrow('storage');
    expect(restarted.status).toBe('locked');
    expect(f.events).not.toContain('read-session');
    expect(f.events).not.toContain('request');
    if (phase !== 'clear') expect(f.events).not.toContain('clear');
    await expect(restarted.connect({clientId: ready.clientId, pair: initialPair})).rejects.toThrow('locked');
    f.fail(undefined);
    f.events.length = 0;
    await restarted.retryPurge();
    expect(restarted.status).toBe('disconnected');
    const retrySteps = phase === 'clear' ? ['begin', 'finish', 'verify', 'clear', 'read-session'] : ['finish', 'verify', 'clear', 'read-session'];
    expect(f.events.filter(step => step !== 'read-purge')).toEqual(retrySteps);
    expect(f.disk.pending).toBeNull();
    expect(f.disk.session).toBeNull();
    expect([...f.disk.files]).toEqual(['12/4']);
  });
}

test('repository removal recovers on restart without erasing credentials or out-of-scope data', async () => {
  const f = fixture();
  const first = f.makeSession();
  await first.startup();
  f.removeRepository();
  f.fail('finish');
  await expect(first.recheck()).rejects.toThrow('storage');
  expect(first.status).toBe('locked');
  expect(f.disk.pending).toEqual([7, 4]);
  expect(f.disk.session).not.toBeNull();
  f.fail(undefined);
  f.events.length = 0;
  const restarted = f.makeSession();
  await restarted.startup();
  expect(restarted.status).toBe('empty');
  expect(f.events.indexOf('clear')).toBeLessThan(f.events.indexOf('read-session'));
  expect(f.events.indexOf('read-session')).toBeLessThan(f.events.indexOf('request'));
  expect(f.disk.session).not.toBeNull();
  expect([...f.disk.files]).toEqual(['7/23', '12/4']);
});

test('an unacknowledged clear after unlink stays locked and can re-arm before a verified retry', async () => {
  const f = fixture();
  const session = f.makeSession();
  await session.startup();
  f.fail('clear-unlinked');
  await expect(session.logout()).rejects.toThrow('storage');
  expect(session.status).toBe('locked');
  expect(f.disk.pending).toBeNull();
  f.fail(undefined);
  f.events.length = 0;
  await session.retryPurge();
  expect(f.events.filter(step => step !== 'read-purge')).toEqual(['begin', 'finish', 'verify', 'clear']);
  expect(session.status).toBe('disconnected');
  expect(f.disk.pending).toBeNull();
});

test('a native denial fence prevents the fallback tombstone and blocks even after restart', async () => {
  const f = fixture();
  const first = f.makeSession();
  await first.startup();
  f.fail('begin-fenced');
  f.events.length = 0;
  await expect(first.logout()).rejects.toThrow('storage');
  expect(first.status).toBe('locked');
  expect(f.events).not.toContain('write-session');
  expect(f.disk.session).not.toBeNull();
  f.fail(undefined);
  f.events.length = 0;
  const restarted = f.makeSession();
  await expect(restarted.startup()).rejects.toThrow('storage');
  expect(restarted.status).toBe('locked');
  expect(f.events).toEqual(['read-purge']);
});

test('a failed scoped publication with no fence can preserve a credential-free account tombstone', async () => {
  const f = fixture();
  const first = f.makeSession();
  await first.startup();
  f.removeRepository();
  f.fail('begin-unpublished');
  await expect(first.recheck()).rejects.toThrow('storage');
  expect(first.status).toBe('locked');
  expect(f.disk.pending).toBeNull();
  const tombstone = JSON.parse(f.disk.session!);
  expect(tombstone).toMatchObject({phase: 'purging', marker: account});
  expect(tombstone).not.toHaveProperty('pair');
  f.fail(undefined);
  f.events.length = 0;
  const restarted = f.makeSession();
  await restarted.startup();
  expect(restarted.status).toBe('disconnected');
  expect(f.events.filter(step => step !== 'read-purge')).toEqual(['read-session', 'begin', 'finish', 'verify', 'clear']);
  expect([...f.disk.files]).toEqual(['12/4']);
  expect(f.disk.session).toBeNull();
});

test('a device lock arriving during credential read prevents publication to the session', async () => {
  const f = fixture();
  const port = f.port();
  const read = port.readSession;
  port.readSession = async () => {
    const record = await read();
    f.lock(false);
    return record;
  };
  const session = new GitHubSession(new GitHubTransport(async () => {
    f.events.push('request');
    throw new Error('unexpected inventory request');
  }, clock()), createAndroidSessionStorage(port));
  await expect(session.startup()).rejects.toThrow('storage');
  expect(session.status).toBe('locked');
  expect(f.events).toContain('read-session');
  expect(f.events).not.toContain('request');
});

test('clear requires fresh matching verification; neither widening nor restart carries proof', async () => {
  const f = fixture();
  const first = createAndroidSessionStorage(f.port());
  await first.writePurge(repository);
  await expect(first.purgeData({...account, repositoryId: 23})).rejects.toThrow('storage');
  await first.purgeData(repository);
  expect(await first.verifyPurged(repository)).toBe(true);
  const restarted = createAndroidSessionStorage(f.port());
  await expect(restarted.clearPurge()).rejects.toThrow('storage');
  await restarted.writePurge(account);
  await expect(restarted.clearPurge()).rejects.toThrow('storage');
  await expect(restarted.writePurge(repository)).rejects.toThrow('storage');
  await expect(restarted.writePurge({accountId: 12})).rejects.toThrow('storage');
  await restarted.purgeData(account);
  expect(await restarted.verifyPurged(account)).toBe(true);
  await restarted.clearPurge();
  expect(f.disk.session).toBeNull();
  expect([...f.disk.files]).toEqual(['12/4']);
});

test('only literal native acknowledgments and bounded valid wire records are accepted', async () => {
  const f = fixture();
  const native = f.port();
  const store = createAndroidSessionStorage(native);
  f.lock('true');
  await expect(store.readPurge()).rejects.toThrow('storage');
  expect(f.events).toEqual([]);
  f.lock(true);
  const read = native.readPendingPurge;
  for (const wire of [undefined, [], [7], [7, null], [7, '0'], [0, 4], [7, Number.MAX_SAFE_INTEGER + 1]]) {
    native.readPendingPurge = async () => wire;
    await expect(store.readSession()).rejects.toThrow('storage');
  }
  expect(f.events).not.toContain('read-session');
  native.readPendingPurge = read;
  const write = native.writeSession;
  native.writeSession = async () => 1;
  await expect(store.writeSession(ready)).rejects.toThrow('storage');
  native.writeSession = write;
  await store.writeSession({...ready, phase: 'refreshing'});
  expect(await store.readSession()).toMatchObject({phase: 'refreshing'});
  expect(JSON.parse(f.disk.session!)).not.toHaveProperty('pair');
  f.disk.session = ' '.repeat(2049);
  await expect(store.readSession()).rejects.toThrow('storage');
  await store.writePurge(account);
  native.finishPurge = async () => undefined;
  await expect(store.purgeData(account)).rejects.toThrow('storage');
  native.verifyPurge = async () => 'true';
  await expect(store.verifyPurged(account)).rejects.toThrow('storage');
  await expect(store.clearPurge()).rejects.toThrow('storage');
  expect(f.disk.pending).toEqual([7, 0]);
});

test.each([false, undefined, Promise.resolve(true)])('logout refuses a non-synchronous or negative closure acknowledgment (%p)', async ack => {
  const f = fixture();
  const native = f.port();
  // Simulate malformed results from an untyped bridge.
  native.closeForLogout = (() => ack) as AndroidPrivateStoragePort['closeForLogout'];
  const session = new GitHubSession(new GitHubTransport(async url => {
    return inventory(url) ?? new Response(null, {status: 500});
  }, clock()), createAndroidSessionStorage(native));
  await session.startup();
  expect(session.status).toBe('authorized');
  f.events.length = 0;
  await expect(session.logout()).rejects.toThrow('storage');
  expect(session.status).toBe('locked');
  expect(f.events).toEqual([]);
  expect(f.disk.pending).toBeNull();
});

test('injected app stays closed at inactive startup and while waiting for journal clear', async () => {
  const f = fixture();
  const native = f.port();
  const store = createAndroidSessionStorage(native);
  await store.writePurge(account);
  f.events.length = 0;
  const clear = native.clearPurge;
  const reachedClear = deferred<void>();
  const releaseClear = deferred<void>();
  native.clearPurge = async () => { reachedClear.resolve(); await releaseClear.promise; return clear(); };
  let foreground: ((active: boolean) => void) | undefined;
  let active = false;
  const app = createNativeApplication({sessionStorage: store, clock: clock(), async fetch() { f.events.push('request'); throw new Error('unexpected'); },
    lifecycle: {isActive: () => active, subscribe(handler) { foreground = handler; return () => {}; }}, async openBrowser() {},
    readingStore: {loadSize: () => undefined, loadPositions: () => [], saveSize: () => true, savePosition: () => true}});
  const detached = app.attach();
  try {
    await Bun.sleep(0);
    expect(app.getSnapshot().state).toBe('locked');
    expect(f.events).toEqual([]);
    const disconnected = deferred<void>();
    const unsubscribe = app.subscribe(() => { if (app.getSnapshot().state === 'disconnected') disconnected.resolve(); });
    active = true;
    foreground?.(active);
    await reachedClear.promise;
    expect(app.getSnapshot().state).toBe('checking');
    expect(app.data.repositories).toEqual([]);
    expect(app.data.document('unknown').status).toBe('locked');
    expect(f.events).not.toContain('read-session');
    expect(f.events).not.toContain('request');
    releaseClear.resolve();
    await disconnected.promise;
    unsubscribe();
    expect(f.disk.pending).toBeNull();
  } finally { releaseClear.resolve(); detached(); }
});
