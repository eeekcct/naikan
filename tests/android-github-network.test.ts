import {expect, test} from 'bun:test';
import {GitHubTransport, type GitHubClock} from '../src/core/githubTransport';
import {createGitHubFetch} from '../src/platform/githubFetchAdapter';
import {createAndroidGitHubBackend, type AndroidGitHubModule} from '../src/platform/androidGitHubNetwork';

const clock: GitHubClock = {now: () => 0, wallNow: () => 0, after: () => () => {}};
const fixture = (patch: Partial<AndroidGitHubModule> = {}) => {
  const cancelled: number[] = [];
  const bridge: AndroidGitHubModule = {
    open: () => 1, response: async () => ({status: 200, headers: {}, hasBody: true}),
    read: async () => null, abort: id => { cancelled.push(id); }, ...patch,
  };
  const fetch = createGitHubFetch({kind: 'verified', fetch: createAndroidGitHubBackend(bridge)});
  return {fetch, cancelled, transport: new GitHubTransport(fetch, clock)};
};

test('passes the resource limit to native and reads bounded binary chunks', async () => {
  let read = 0;
  const {transport} = fixture({
    open: (url, method, headers, maxBytes, body) => {
      expect([url, method, maxBytes, body]).toEqual(['https://api.github.com/user', 'GET', 3, null]);
      expect(headers.Authorization).toBe('Bearer ghu_fixture');
      return 1;
    },
    read: async () => read++ === 0 ? Uint8Array.of(0, 128, 255) : null,
  });
  expect((await transport.get('/user', 'ghu_fixture', {maxBytes: 3})).bytes).toEqual(Uint8Array.of(0, 128, 255));
});

test('native overflow is not retried or downgraded to offline', async () => {
  let calls = 0;
  const {transport, cancelled} = fixture({read: async () => { calls++; throw {code: 'ERR_NAIKAN_LIMIT'}; }});
  await expect(transport.get('/user', 'ghu_fixture', {maxBytes: 0})).rejects.toMatchObject({code: 'limit'});
  expect(calls).toBe(1);
  expect(cancelled).toEqual([1]);
});

test('403 overflow preserves invalid-response and the HTTP status', async () => {
  const {transport} = fixture({response: async () => ({status: 403, headers: {}, hasBody: true}),
    read: async () => { throw {code: 'ERR_NAIKAN_LIMIT'}; }});
  await expect(transport.get('/user', 'ghu_fixture', {maxBytes: 0})).rejects.toMatchObject({code: 'invalid-response', status: 403});
});

test('abort before headers cancels the registered native call without publishing the response', async () => {
  let complete!: (value: {status: number; headers: object; hasBody: boolean}) => void;
  const {fetch, cancelled} = fixture({response: () => new Promise(resolve => { complete = resolve; })});
  const controller = new AbortController();
  const result = fetch('https://api.github.com/user', {method: 'GET', headers: {}, redirect: 'manual', signal: controller.signal, maxBytes: 0});
  controller.abort();
  complete({status: 200, headers: {}, hasBody: true});
  await expect(result).rejects.toMatchObject({code: 'cancelled'});
  expect(cancelled).toEqual([1]);
});

test('rate-limit headers are applied without reading native error bodies', async () => {
  const {transport, cancelled} = fixture({response: async () => ({status: 429, headers: {'retry-after': '60'}, hasBody: false}),
    read: async () => { throw Error('unexpected read'); }});
  await expect(transport.get('/user', 'ghu_fixture', {maxBytes: 0})).rejects.toMatchObject({code: 'rate-limit', status: 429});
  expect(cancelled).toEqual([1]);
});

test('accepts exact Git SHA-1 and SHA-256 object IDs through both JS validators', async () => {
  const {transport} = fixture();
  for (const kind of ['trees', 'blobs']) {
    for (const length of [40, 64]) await transport.get(`/repos/sample/fixture/git/${kind}/${'a'.repeat(length)}`, 'ghu_fixture');
    for (const length of [39, 41, 63, 65]) {
      await expect(transport.get(`/repos/sample/fixture/git/${kind}/${'a'.repeat(length)}`, 'ghu_fixture')).rejects.toMatchObject({code: 'invalid'});
    }
  }
});
