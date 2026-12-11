import {expect, test} from 'bun:test';
import {createNativeBoundaryProbe} from '../src/platform/nativeBoundaryProbe';
import {loadNativeBoundaryProbe} from '../src/platform/nativeBoundaryProbeEntry';
import {nativeGitHubFetch} from '../src/platform/githubFetch.native';

test('accepts exact-budget, overflow and zero outcomes from the fixture bridge', async () => {
  const probe = createNativeBoundaryProbe({async probeReceive(limit, first, second) {
    const received = first + second;
    return received <= limit ? received : -1;
  }, async probeMutation() { return true; }});
  expect(await probe.receive(4, 2, 2)).toEqual({kind: 'complete', bytes: 4});
  expect(await probe.receive(4, 4, 1)).toEqual({kind: 'limit'});
  expect(await probe.receive(0, 0, 0)).toEqual({kind: 'complete', bytes: 0});
});

test('fails closed without the native module or when bridge counts are impossible', async () => {
  await expect(loadNativeBoundaryProbe().receive(3, 1, 1)).rejects.toThrow('unsupported');
  const probe = createNativeBoundaryProbe({async probeReceive() { return 1; }, async probeMutation() { return true; }});
  await expect(probe.receive(3, 1, 1)).rejects.toThrow('invalid-response');
  await expect(probe.receive(3, 1, 99_999)).rejects.toThrow('invalid');
});

test('the native app entry has no dispatch backend for real requests', async () => {
  await expect(nativeGitHubFetch('https://api.github.com/user', {
    method: 'GET', headers: {}, redirect: 'manual', signal: new AbortController().signal, maxBytes: 0,
  })).rejects.toThrow('unsupported');
});

test('requires exact positive acknowledgment for set and delete; suppresses native diagnostics', async () => {
  const operations: string[] = [];
  const probe = createNativeBoundaryProbe({async probeReceive() { return 0; }, async probeMutation(operation) {
    operations.push(operation);
    if (operations.length === 1) return false;
    if (operations.length === 2) throw new Error('raw native diagnostic');
    if (operations.length === 3) return 1;
    return true;
  }});
  await expect(probe.mutate('set')).rejects.toThrow(/^storage$/);
  await expect(probe.mutate('remove')).rejects.toThrow(/^storage$/);
  await expect(probe.mutate('remove')).rejects.toThrow(/^storage$/);
  await probe.mutate('remove');
  expect(operations).toEqual(['set', 'remove', 'remove', 'remove']);
});
