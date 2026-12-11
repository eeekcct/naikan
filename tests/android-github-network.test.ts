import {expect, test} from 'bun:test';
import {GitHubTransport, type GitHubClock} from '../src/core/githubTransport';
import {createGitHubFetch} from '../src/platform/githubFetchAdapter';
import {createAndroidGitHubBackend, type AndroidGitHubModule} from '../src/platform/androidGitHubNetwork';

const clock: GitHubClock = {now: () => 0, wallNow: () => 0, after: () => () => {}};
test('pulls inert wire values and acknowledges only delivered results', async () => {
  const log: string[] = [];
  let poll = 0;
  const bridge: AndroidGitHubModule = {
    open: () => 1,
    start: (_id: number, read: boolean) => log.push(read ? 'read' : 'response'),
    take: () => [null, {value: {status: 200, headers: {etag: '~__expo_dynamic_extension__#123'}, hasBody: true}},
      {value: '0080ff'}, {value: null}][poll++],
    finish: () => log.push('finish'),
    abort: () => log.push('abort'),
  };
  const backend = createAndroidGitHubBackend(bridge);
  const response = await backend('https://api.github.com/user', {method: 'GET', headers: {}, redirect: 'manual',
    signal: new AbortController().signal, maxBytes: 3});
  expect(response.headers.get('etag')).toBe('__expo_dynamic_extension__#123');
  const reader = response.body!.getReader();
  expect(await reader.read()).toEqual({done: false, value: Uint8Array.of(0, 128, 255)});
  expect(await reader.read()).toEqual({done: true});
  expect(log).toEqual(['response', 'finish', 'read', 'finish', 'read', 'finish']);
});

const fixture = (patch: Partial<Omit<AndroidGitHubModule, 'start'|'take'|'finish'>> & {
  response?: () => unknown;
  read?: () => unknown;
} = {}) => {
  const cancelled: number[] = [];
  let read = false;
  const bridge: AndroidGitHubModule = {
    open: patch.open ?? (() => 1), start: (_id, next) => { read = next; },
    take: () => read ? (patch.read ? patch.read() : {value: null}) :
      (patch.response ? patch.response() : {value: {status: 200, headers: {}, hasBody: true}}),
    finish: () => {}, abort: patch.abort ?? (id => { cancelled.push(id); }),
  };
  const backend = createAndroidGitHubBackend(bridge);
  const fetch = createGitHubFetch({kind: 'verified', fetch: backend});
  return {fetch, backend, cancelled, transport: new GitHubTransport(fetch, clock)};
};

test('passes the resource limit to native and reads bounded binary chunks', async () => {
  let read = 0;
  const {transport} = fixture({
    open: (url, method, headers, maxBytes, body) => {
      expect([url, method, maxBytes, body]).toEqual(['https://api.github.com/user', 'GET', 3, null]);
      expect(headers.Authorization).toBe('Bearer ghu_fixture');
      return 1;
    },
    read: () => ({value: read++ === 0 ? '0080ff' : null}),
  });
  expect((await transport.get('/user', 'ghu_fixture', {maxBytes: 3})).bytes).toEqual(Uint8Array.of(0, 128, 255));
});

test('native overflow is not retried or downgraded to offline', async () => {
  let calls = 0;
  const {transport, cancelled} = fixture({read: () => { calls++; return {code: 'ERR_NAIKAN_LIMIT'}; }});
  await expect(transport.get('/user', 'ghu_fixture', {maxBytes: 0})).rejects.toMatchObject({code: 'limit'});
  expect(calls).toBe(1);
  expect(cancelled).toEqual([1]);
});

test('403 overflow preserves invalid-response and the HTTP status', async () => {
  const {transport} = fixture({response: () => ({value: {status: 403, headers: {}, hasBody: true}}),
    read: () => ({code: 'ERR_NAIKAN_LIMIT'})});
  await expect(transport.get('/user', 'ghu_fixture', {maxBytes: 0})).rejects.toMatchObject({code: 'invalid-response', status: 403});
});

test('abort before headers cancels the registered native call without publishing the response', async () => {
  let ready = false;
  let polls = 0;
  const {fetch, cancelled} = fixture({response: () => { polls++; return ready ? {value: {status: 200, headers: {}, hasBody: true}} : null; }});
  const controller = new AbortController();
  const result = fetch('https://api.github.com/user', {method: 'GET', headers: {}, redirect: 'manual', signal: controller.signal, maxBytes: 0});
  controller.abort();
  ready = true;
  await expect(result).rejects.toMatchObject({code: 'cancelled'});
  expect(polls).toBe(1);
  expect(cancelled).toEqual([1]);
});

test('rate-limit headers are applied without reading native error bodies', async () => {
  const {transport, cancelled} = fixture({response: () => ({value: {status: 429, headers: {'retry-after': '~60'}, hasBody: false}}),
    read: () => { throw Error('unexpected read'); }});
  await expect(transport.get('/user', 'ghu_fixture', {maxBytes: 0})).rejects.toMatchObject({code: 'rate-limit', status: 429});
  expect(cancelled).toEqual([1]);
});

test('refused bodyless errors retain status and apply only evidenced cooldowns without pulling', async () => {
  const cases = [
    {status: 401, headers: {}, code: 'http', retryAt: undefined},
    {status: 404, headers: {}, code: 'http', retryAt: undefined},
    {status: 429, headers: {'retry-after': '~45'}, code: 'rate-limit', retryAt: 45_000},
    {status: 429, headers: {}, code: 'rate-limit', retryAt: 60_000},
    {status: 403, headers: {'x-ratelimit-remaining': '~0', 'x-ratelimit-reset': '~120'}, code: 'rate-limit', retryAt: 120_000},
    {status: 403, headers: {'retry-after': '~45'}, code: 'rate-limit', retryAt: 45_000},
    {status: 403, headers: {'x-ratelimit-remaining': '~7'}, code: 'invalid-response', retryAt: undefined},
    {status: 403, headers: {}, code: 'invalid-response', retryAt: undefined},
  ];
  for (const {status, headers, code, retryAt} of cases) {
    let opens = 0;
    let reads = 0;
    const {transport, cancelled} = fixture({
      open: () => ++opens,
      response: () => ({value: {status, headers, hasBody: false}}),
      read: () => { reads++; return {value: null}; },
    });
    await expect(transport.get('/user', 'ghu_fixture', {maxBytes: 0})).rejects.toMatchObject({code, status, retryAt});
    expect(transport.retryAt).toBe(retryAt ?? 0);
    if (retryAt !== undefined) {
      await expect(transport.get('/user', 'ghu_fixture')).rejects.toMatchObject({code: 'rate-limit', retryAt});
    }
    expect(opens).toBe(1);
    expect(reads).toBe(0);
    expect(cancelled).toEqual([1]);
  }
});

test('refused bodyless 503 uses only the existing bounded GET retry', async () => {
  let opens = 0;
  let reads = 0;
  const waits: number[] = [];
  const {fetch, cancelled} = fixture({
    open: () => ++opens,
    response: () => ({value: {status: 503, headers: {}, hasBody: false}}),
    read: () => { reads++; return {value: null}; },
  });
  const transport = new GitHubTransport(fetch, {...clock, after(ms, callback) {
    if (ms < 15_000) { waits.push(ms); queueMicrotask(callback); }
    return () => {};
  }});
  await expect(transport.get('/user', 'ghu_fixture', {maxBytes: 0})).rejects.toMatchObject({code: 'http', status: 503});
  expect(waits).toEqual([250]);
  expect(opens).toBe(2);
  expect(reads).toBe(0);
  expect(cancelled).toEqual([1, 2]);
});

test('native redirect refusal retains the fixed redirect error without reading a body', async () => {
  let reads = 0;
  const {fetch, cancelled} = fixture({response: () => ({code: 'ERR_NAIKAN_REDIRECT'}),
    read: () => { reads++; return {value: null}; }});
  await expect(fetch('https://api.github.com/user', {method: 'GET', headers: {}, redirect: 'manual',
    signal: new AbortController().signal, maxBytes: 0})).rejects.toMatchObject({code: 'redirect'});
  expect(reads).toBe(0);
  expect(cancelled).toEqual([1]);
});

test('rejects noncanonical or oversized wire chunks before allocating byte output', async () => {
  for (const invalid of ['', '0', '0\n', 'FF', '_0', 'a0'.repeat(8193), Uint8Array.of(1)]) {
    const {transport, cancelled} = fixture({read: () => ({value: invalid})});
    await expect(transport.get('/user', 'ghu_fixture', {maxBytes: 8192})).rejects.toMatchObject({code: 'invalid-response'});
    expect(cancelled).toEqual([1]);
  }
});

test('refuses a second read during delivery and discards a pending read on cancellation', async () => {
  let reads = 0;
  const {backend, cancelled} = fixture({read: () => { reads++; return null; }});
  const response = await backend('https://api.github.com/user', {method: 'GET', headers: {}, redirect: 'manual',
    signal: new AbortController().signal, maxBytes: 8192});
  const reader = response.body!.getReader();
  const pending = reader.read();
  await expect(reader.read()).rejects.toMatchObject({code: 'invalid-response'});
  await reader.cancel();
  await expect(pending).rejects.toMatchObject({code: 'cancelled'});
  expect(reads).toBe(1);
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
