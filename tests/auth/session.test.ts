import {expect, test} from 'bun:test';
import {GitHubSession} from '../../src/core/session';
import {GitHubTransport, type GitHubFetch} from '../../src/core/githubTransport';
import {clock, deferred, json} from './helpers';
import {fixture, initialPair, inventory, repo, setupStorage} from './sessionFixtures';

const rotated = {access_token: 'ghu_next', refresh_token: 'ghr_next', expires_in: 3600, refresh_token_expires_in: 7200, token_type: 'bearer'};

test('expires at five minutes monotonic; failed revalidation never extends an existing lease', async () => {
  let failing = false;
  const {session, time} = await fixture(async url => failing ? new Response(null, {status: 304}) : inventory(url)!);
  time.advance(299000);
  failing = true;
  await expect(session.recheck()).rejects.toMatchObject({code: 'invalid-response'});
  expect(session.list().map(v => v.id)).toEqual([4]);
  time.advance(1000);
  expect(session.list()).toEqual([]);
  expect(() => session.access(4)).toThrow();
});

test('refresh rotation writes marker first and publishes only after atomic pair write; late old 401 reuses refresh', async () => {
  const tooLate = deferred<Response>();
  const entered = deferred<void>();
  const ready = deferred<void>();
  const saved = deferred<void>();
  const store = setupStorage();
  const write = store.storage.writeSession;
  store.storage.writeSession = async record => { if (record.phase === 'ready' && record.pair.accessToken === 'ghu_next') { ready.resolve(); await saved.promise; } await write(record); };
  let refreshes = 0;
  const {session} = await fixture(async (url, req) => {
    if (url.includes('/login/oauth/')) { refreshes++; expect(store.record()?.phase).toBe('refreshing'); expect(req.body).not.toContain('client_secret'); return json(rotated); }
    const info = inventory(url);
    if (info) return info;
    if (req.headers.Authorization === 'Bearer ghu_next') return new Response('ok');
    if (url.endsWith('/main')) { entered.resolve(); return tooLate.promise; }
    return new Response(null, {status: 401});
  }, store);
  const path = '/repos/sample-owner/fixture';
  const late = session.repositoryGet(4, `${path}/commits/main`);
  const lateOutcome = late.catch(error => error);
  await entered.promise;
  const first = session.repositoryGet(4, path);
  await ready.promise;
  expect(session.list()).toEqual([]);
  expect(store.record()?.phase).toBe('refreshing');
  saved.resolve();
  await expect(first).resolves.toMatchObject({status: 200});
  tooLate.resolve(new Response(null, {status: 401}));
  const outcome = await lateOutcome;
  expect(outcome instanceof Error ? ['locked', 'cancelled'].includes(outcome.message) : outcome.status === 200).toBe(true);
  expect(refreshes).toBe(1);
});

test('an ambiguous refresh is never retried even after restart', async () => {
  let refreshes = 0;
  const fetch: GitHubFetch = async url => {
    if (url.includes('/login/oauth/')) { refreshes++; throw new Error('fixture network failure'); }
    return inventory(url) ?? new Response(null, {status: 401});
  };
  const {session, store, time} = await fixture(fetch);
  await expect(session.repositoryGet(4, '/repos/sample-owner/fixture')).rejects.toMatchObject({code: 'locked'});
  expect(store.record()?.phase).toBe('refreshing');
  const restored = new GitHubSession(new GitHubTransport(fetch, time), store.storage);
  await restored.startup();
  expect(restored.list()).toEqual([]);
  expect(restored.status).toBe('locked');
  expect(refreshes).toBe(1);
});

test('a failed GET replay after 401 cannot dispatch a second replay', async () => {
  const time = clock();
  const replay = deferred<void>();
  let calls = 0;
  const {session} = await fixture(async url => {
    if (url.includes('/login/oauth/')) return json(rotated);
    const info = inventory(url);
    if (info) return info;
    if (++calls === 1) return new Response(null, {status: 401});
    replay.resolve();
    return new Response(null, {status: 503});
  }, setupStorage(), time);
  const result = session.repositoryGet(4, '/repos/sample-owner/fixture').catch(error => error);
  await replay.promise;
  // Drain the transport's microtasks before advancing the fixture clock.
  await new Promise<void>(resolve => setTimeout(resolve, 0));
  time.advance(250);
  expect(await result).toMatchObject({code: 'http', status: 503});
  expect(calls).toBe(2);
  expect(session.status).toBe('locked');
});

test('a rate-limited 403 on the GET replay keeps the revalidated repository visible', async () => {
  const tokens: string[] = [];
  let checks = 0;
  const {session, store} = await fixture(async (url, request) => {
    if (url.includes('/login/oauth/')) return json(rotated);
    if (url.endsWith('/user')) checks++;
    const info = inventory(url);
    if (info) return info;
    tokens.push(request.headers.Authorization);
    return tokens.length === 1 ? new Response(null, {status: 401}) : new Response(null, {status: 403, headers: {'Retry-After': '5'}});
  });
  const path = '/repos/sample-owner/fixture';
  await expect(session.repositoryGet(4, path)).rejects.toMatchObject({code: 'rate-limit', status: 403, retryAt: 5000});
  expect(session.list().map(v => v.id)).toEqual([4]);
  expect(session.access(4).signal.aborted).toBe(false);
  await expect(session.repositoryGet(4, path)).rejects.toMatchObject({code: 'rate-limit', retryAt: 5000});
  expect(tokens).toEqual(['Bearer ghu_first', 'Bearer ghu_next']);
  expect(checks).toBe(2);
  expect(store.events).not.toContain('purge:4');
});

test('an unclassifiable forbidden GET replay does not revoke the revalidated lease', async () => {
  let calls = 0;
  const {session, store} = await fixture(async url => {
    if (url.includes('/login/oauth/')) return json(rotated);
    return inventory(url) ?? new Response(null, {status: ++calls === 1 ? 401 : 403});
  });
  await expect(session.repositoryGet(4, '/repos/sample-owner/fixture')).rejects.toMatchObject({code: 'invalid-response', status: 403});
  expect(session.list().map(v => v.id)).toEqual([4]);
  expect(store.events).not.toContain('purge:4');
});

test('a broken diagnostic stream on the GET replay does not revoke the revalidated lease', async () => {
  let calls = 0;
  const {session} = await fixture(async url => {
    if (url.includes('/login/oauth/')) return json(rotated);
    const info = inventory(url);
    if (info) return info;
    if (++calls === 1) return new Response(null, {status: 401});
    const diagnostic = new ReadableStream({start(c) { c.error(new Error('fixture stream failure')); }});
    return new Response(diagnostic, {status: 403});
  });
  await expect(session.repositoryGet(4, '/repos/sample-owner/fixture')).rejects.toMatchObject({code: 'invalid-response', status: 403});
  expect(session.list().map(v => v.id)).toEqual([4]);
});

test('a stalled forbidden diagnostic on the GET replay still honors the request deadline', async () => {
  let calls = 0;
  const reading = deferred<void>();
  const {session, time} = await fixture(async url => {
    if (url.includes('/login/oauth/')) return json(rotated);
    const info = inventory(url);
    if (info) return info;
    if (++calls === 1) return new Response(null, {status: 401});
    return {status: 403, headers: new Headers(), body: {getReader: () => ({
      read: () => { reading.resolve(); return new Promise(() => {}); }, cancel: async () => {}, releaseLock() {},
    })}};
  });
  const result = session.repositoryGet(4, '/repos/sample-owner/fixture', {deadline: 100}).catch(error => error);
  await reading.promise;
  time.advance(100);
  expect(await result).toMatchObject({code: 'timeout', status: 403});
  expect(session.list().map(v => v.id)).toEqual([4]);
});

test.each([403, 404])('a confirmed %i on the GET replay is denied and triggers inventory exclusion', async (status: number) => {
  let calls = 0;
  const {session, store} = await fixture(async url => {
    if (url.includes('/login/oauth/')) return json(rotated);
    const info = inventory(url, calls < 2 ? [repo] : []);
    if (info) return info;
    return ++calls === 1 ? new Response(null, {status: 401}) : json({message: 'Resource not accessible by integration'}, {status});
  });
  await expect(session.repositoryGet(4, '/repos/sample-owner/fixture')).rejects.toMatchObject({code: 'denied', status});
  expect(calls).toBe(2);
  expect(session.list()).toEqual([]);
  expect(store.events).toContain('purge:4');
});

test('resuming during a connection save rechecks before adopting the inventory', async () => {
  const store = setupStorage();
  const saveStarted = deferred<void>();
  const finishSave = deferred<void>();
  const write = store.storage.writeSession;
  let permitted = true;
  store.storage.writeSession = async record => {
    saveStarted.resolve();
    await finishSave.promise;
    await write(record);
  };
  const session = new GitHubSession(new GitHubTransport(async url => inventory(url, permitted ? [repo] : [])!, clock()), store.storage);
  await session.startup();
  const connecting = session.connect({clientId: 'Iv1.synthetic', pair: initialPair});
  await saveStarted.promise;
  await session.setForeground(false);
  permitted = false;
  await session.setForeground(true);
  finishSave.resolve();
  await connecting;
  expect(session.list()).toEqual([]);
  expect(session.status).toBe('empty');
  expect(store.events).toContain('purge:4');
});

test('purge is journaled before deletion and resumed on startup before reading session', async () => {
  const {session, store, time} = await fixture();
  store.events.length = 0;
  const erase = store.storage.purgeData;
  store.storage.purgeData = async () => { throw new Error('simulated crash'); };
  await expect(session.logout()).rejects.toMatchObject({code: 'storage'});
  expect(store.events).toEqual(['mark']);
  expect(store.marker()).toEqual({accountId: 7});
  expect(session.list()).toEqual([]);
  store.events.length = 0;
  store.storage.purgeData = erase;
  const restored = new GitHubSession(new GitHubTransport(async () => { throw new Error('unexpected network'); }, time), store.storage);
  await restored.startup();
  expect(store.events).toEqual(['read-purge', 'purge:all', 'verify', 'clear', 'read-session']);
  expect(restored.status).toBe('disconnected');
});

test('403 hides the target immediately; completed exclusion purges only that repository', async () => {
  let permitted = true;
  const verify = deferred<Response>();
  const entered = deferred<void>();
  const {session, store} = await fixture(async url => {
    if (!permitted && url.endsWith('/user')) { entered.resolve(); return verify.promise; }
    return inventory(url, permitted ? [repo] : []) ?? json({message: 'Resource not accessible by integration'}, {status: 403});
  });
  permitted = false;
  const failed = session.repositoryGet(4, '/repos/sample-owner/fixture');
  const result = failed.catch(error => error);
  await entered.promise;
  expect(session.list()).toEqual([]);
  expect(() => session.access(4)).toThrow();
  verify.resolve(json({id: 7}));
  expect(await result).toMatchObject({code: 'denied'});
  expect(store.events).toContain('purge:4');
  expect(store.record()?.phase).toBe('ready');
});

test('a held publish cannot use its old permit or delay denial while logout is pending', async () => {
  const {session, store} = await fixture();
  const permit = session.access(4);
  const waiting = deferred<void>();
  const publish = deferred<void>();
  let written = false;
  store.events.length = 0;
  const write = session.commitRepositoryData(permit, async () => {
    waiting.resolve();
    await publish.promise;
    permit.assert(); // Recheck at the guarded publication seam, not just request creation.
    written = true;
  }).catch((error: unknown) => error);
  await waiting.promise;
  const logout = session.logout();
  try {
    expect(permit.signal.aborted).toBe(true);
    expect(session.list()).toEqual([]);
  } finally { publish.resolve(); await logout; }
  expect(await write).toMatchObject({code: 'locked'});
  expect(written).toBe(false);
  expect(store.events).toEqual(['mark', 'purge:all', 'verify', 'clear']);
});

test('neither same-account reauthorization nor another account bypasses an incomplete logout', async () => {
  let account = 7;
  let fetches = 0;
  const {session, store} = await fixture(async url => { fetches++; return inventory(url, [repo], account)!; });
  const old = session.access(4);
  const verify = store.storage.verifyPurged;
  store.storage.verifyPurged = async () => false;
  await expect(session.logout()).rejects.toMatchObject({code: 'storage'});
  expect(store.marker()).toEqual({accountId: 7});
  const authorization = {clientId: 'Iv1.synthetic', pair: {...initialPair, accessToken: 'ghu_new', refreshToken: 'ghr_new'}};
  const before = fetches;
  for (const attemptedAccount of [7, 8]) {
    account = attemptedAccount;
    await expect(session.connect(authorization)).rejects.toMatchObject({code: 'locked'});
    expect(session.list()).toEqual([]);
    expect(() => old.assert()).toThrow();
    expect(store.marker()).toEqual({accountId: 7});
  }
  expect(fetches).toBe(before);
  store.storage.verifyPurged = verify;
  await session.retryPurge();
  expect(store.marker()).toBeNull();
  await session.connect(authorization);
  expect(session.access(4).accountId).toBe(8);
  expect(() => old.assert()).toThrow();
});

for (const loss of ['revoked', 'excluded', 'unknown'] as const) {
  test(`a fresh ${loss} inventory cannot restore an old repository permit`, async () => {
    let allowed = true;
    const {session, store} = await fixture(async url => {
      if (allowed) return inventory(url)!;
      if (loss === 'revoked') {
        if (url.endsWith('/login/oauth/access_token')) return json({error: 'bad_refresh_token'});
        return json({}, {status: 401});
      }
      if (loss === 'unknown' && new URL(url).pathname.endsWith('/repositories')) return json({});
      if (loss === 'unknown') return inventory(url)!;
      return inventory(url, [])!;
    });
    const old = session.access(4);
    store.events.length = 0;
    allowed = false;
    await session.setForeground(false);
    if (loss === 'excluded') await session.setForeground(true);
    else await expect(session.setForeground(true)).rejects.toBeDefined();
    expect(old.signal.aborted).toBe(true);
    expect(session.list()).toEqual([]);
    expect(() => session.access(4)).toThrow();
    expect(store.events.includes('purge:4')).toBe(loss === 'excluded');
    expect(store.events).not.toContain('purge:all');
  });
}
