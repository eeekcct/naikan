import { expect, test } from 'bun:test';
import { bindAndroidLifecycle, type AndroidLifecycleModule } from '../../src/platform/androidLifecycle';
import { createAndroidContentCache, type AndroidCacheModule } from '../../src/platform/androidContentCache';
import { GITHUB_RAW, GitHubError } from '../../src/core/githubTransport';
import type { RepositoryAccess } from '../../src/core/session';

const key = `7/9/${'a'.repeat(40)}/${'b'.repeat(64)}/${GITHUB_RAW}`;
function permit(controller = new AbortController()) {
  return { accountId: 7, repository: { id: 9 }, sessionGeneration: 0, tokenGeneration: 3,
    expiresAt: 900, signal: controller.signal, assert() { if (controller.signal.aborted) throw new GitHubError('locked'); },
  } as RepositoryAccess;
}
function cacheBridge() {
  const calls: unknown[][] = [];
  const bridge: AndroidCacheModule = {
    reserveCache(...args) { calls.push(['reserve', ...args]); return 1; },
    appendCache(id, chunk) { calls.push(['append', id, chunk]); return true; },
    startCache(id) { calls.push(['start', id]); return true; },
    cacheResult() { return '~"synthetic"'; },
    takeCache() { return '~00ff'; },
    cancelCache(id) { calls.push(['cancel', id]); },
  };
  return { bridge, calls, cache: createAndroidContentCache(bridge) };
}

test('fresh native epoch and unknown state close views; event payload cannot reopen them', () => {
  let state: unknown = 1;
  let event = (_: unknown) => {};
  const bridge: AndroidLifecycleModule = {
    lifecycleStamp: () => state,
    addListener(_, listener) { event = listener; return { remove() { event = () => {}; } }; },
  };
  const lifecycle = bindAndroidLifecycle(bridge);
  const observed: boolean[] = [];
  const detach = lifecycle.subscribe(active => observed.push(active));
  expect(lifecycle.isActive()).toBe(true);
  state = 3; event(null); // Native lost and regained admission before JS serviced the event.
  state = null; event(5);
  expect(lifecycle.isActive()).toBe(false);
  state = 5; event(null);
  detach(); event(null);
  expect(observed).toEqual([true, false, true, false, true]);
});

test('same-permit raw cache reads exact bounded body and rejects wrong scope before dispatch', async () => {
  const { cache, calls } = cacheBridge();
  expect(await cache.read(key, permit(), { size: 2 })).toEqual({ etag: '"synthetic"', bytes: new Uint8Array([0, 255]) });
  expect(calls[0]).toEqual(['reserve', 7, 9, 'a'.repeat(40), 'b'.repeat(64), 3, 900, 2, null]);
  await expect(cache.read(key.replace('/9/', '/10/'), permit(), { size: 2 })).rejects.toMatchObject({ code: 'storage' });
  expect(calls.filter(call => call[0] === 'reserve')).toHaveLength(1);
});

test('revoked permit cancels a running read and never takes a late chunk', async () => {
  const { bridge, cache, calls } = cacheBridge();
  const abort = new AbortController();
  bridge.cacheResult = () => { abort.abort(); return '~"synthetic"'; };
  bridge.takeCache = () => { calls.push(['take']); return '~00ff'; };
  await expect(cache.read(key, permit(abort), { size: 2 })).rejects.toMatchObject({ code: 'locked' });
  expect(calls.filter(call => call[0] === 'cancel')).toEqual([['cancel', 1]]);
  expect(calls.some(call => call[0] === 'take')).toBe(false);
});

test('request cancellation prevents dispatch of a partially staged write', async () => {
  const { bridge, cache, calls } = cacheBridge();
  const abort = new AbortController();
  bridge.appendCache = () => { abort.abort(); return true; };
  await expect(cache.write(key, { etag: '"synthetic"', bytes: new Uint8Array(8193) }, permit(),
    { size: 8193, signal: abort.signal })).rejects.toMatchObject({ code: 'cancelled' });
  expect(calls.map(call => call[0])).toEqual(['reserve', 'cancel']);
});
