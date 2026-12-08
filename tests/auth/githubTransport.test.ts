import { expect, test } from 'bun:test';
import { GitHubTransport, type GitHubFetch } from '../../src/core/githubTransport';
import { clock } from './helpers';

test('REST is fixed-host, versioned and never reads a redirect body', async () => {
  const fetch: GitHubFetch = async (url, request) => {
    expect(url).toBe('https://api.github.com/user');
    expect(request).toMatchObject({method: 'GET', redirect: 'manual', headers: {Authorization: 'Bearer ghu_fixture', 'X-GitHub-Api-Version': '2026-03-10'}});
    return {status: 302, headers: new Headers({'Location': 'https://invalid.example/path'}), get body(): never { throw new Error('redirect body read'); }};
  };
  await expect(new GitHubTransport(fetch, clock()).get('/user', 'ghu_fixture')).rejects.toMatchObject({code: 'redirect'});
});

test('rejects arbitrary routes before fetch', async () => {
  const transport = new GitHubTransport(async () => { throw new Error('sent'); }, clock());
  for (const path of ['//example.com/user', '/user?x=1', '/repos/a/../commits/main', '/repos/a/b/contents/file']) {
    await expect(transport.get(path, 'ghu_fixture')).rejects.toMatchObject({code: 'invalid'});
  }
});

test('counts decoded chunks despite an understated content length and aborts over-cap', async () => {
  let cancelled = false;
  const transport = new GitHubTransport(async (_url, {signal}) => {
    signal.addEventListener('abort', () => { cancelled = true; });
    return new Response(new ReadableStream({start(c) { c.enqueue(new Uint8Array(2)); c.enqueue(new Uint8Array(2)); }}), {headers: {'Content-Length': '1', 'Content-Encoding': 'gzip'}});
  }, clock());
  await expect(transport.get('/user', 'ghu_fixture', {maxBytes: 3})).rejects.toMatchObject({code: 'limit'});
  expect(cancelled).toBe(true);
});

test('shared cooldown uses the later of primary reset and Retry-After', async () => {
  const time = clock();
  let calls = 0;
  const transport = new GitHubTransport(async () => {
    calls++;
    return new Response(null, {status: 403, headers: {'Retry-After': '5', 'X-RateLimit-Remaining': '0', 'X-RateLimit-Reset': String(time.wallNow() / 1000 + 120)}});
  }, time);
  await expect(transport.get('/user', 'ghu_fixture')).rejects.toMatchObject({code: 'rate-limit', retryAt: 120000});
  time.advance(119999);
  await expect(transport.oauth('device', {client_id: 'Iv1.synthetic'})).rejects.toMatchObject({code: 'rate-limit'});
  expect(calls).toBe(1);
});

test('a request deadline bounds a stuck body reader', async () => {
  const time = clock();
  let entered!: () => void;
  const reading = new Promise<void>(r => { entered = r; });
  const transport = new GitHubTransport(async () => ({status: 200, headers: new Headers(), body: {getReader: () => ({read: () => { entered(); return new Promise(() => {}); }, cancel: async () => {}, releaseLock() {}})}}), time);
  const pending = transport.get('/user', 'ghu_fixture', {deadline: 100});
  await reading;
  time.advance(100);
  await expect(pending).rejects.toMatchObject({code: 'timeout'});
});
