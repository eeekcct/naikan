import {expect, test} from 'bun:test';
import type {GitHubRequest} from '../src/core/githubTransport';
import {createGitHubFetch} from '../src/platform/githubFetchAdapter';
import {nativeGitHubFetch} from '../src/platform/githubFetch';

const url = 'https://api.github.com/user';
const request: GitHubRequest = {
  method: 'GET', redirect: 'manual', signal: new AbortController().signal, maxBytes: 1024,
  headers: {Authorization: `Bearer ${'ghu_' + 'fixture'}`},
};

test('unverified transport cannot dispatch a credential-bearing request', async () => {
  let calls = 0;
  const fetch = createGitHubFetch({kind: 'unverified', fetch: async () => { calls++; throw new Error(); }});
  await expect(fetch(url, request)).rejects.toThrow('unsupported');
  await expect(nativeGitHubFetch(url, request)).rejects.toThrow('unsupported');
  expect(calls).toBe(0);
});

test('verified backend receives manual redirects, omitted ambient cookies and a separate signal', async () => {
  const controller = new AbortController();
  let nativeSignal: AbortSignal | undefined;
  const fetch = createGitHubFetch({kind: 'verified', fetch: async (_url, init) => {
    expect(init.redirect).toBe('manual');
    expect(init.credentials).toBe('omit');
    expect(init.headers).toEqual(request.headers);
    nativeSignal = init.signal;
    return new Response(null, {status: 304, headers: {'Set-Cookie': 'fixture'}});
  }});
  // Use a structural response with the requested URL, as returned by native fetch.
  const served = createGitHubFetch({kind: 'verified', fetch: fetchFixture});
  // The adapter rejects missing response provenance, and cancels its native request.
  await expect(fetch(url, {...request, signal: controller.signal})).rejects.toThrow('redirect');
  expect(nativeSignal?.aborted).toBe(true);
  expect((await served(url, request)).headers.get('Set-Cookie')).toBeNull();
});

async function fetchFixture(target: string) {
  return {status: 304, url: target, redirected: false, body: null, headers: new Headers({'Set-Cookie': 'fixture'})};
}

test('redirect is rejected without touching the response body or exposing Location', async () => {
  let signal: AbortSignal | undefined;
  const fetch = createGitHubFetch({kind: 'verified', fetch: async (url, init) => {
    signal = init.signal;
    return {status: 307, url, redirected: false, headers: new Headers({Location: 'https://example.invalid/'}), get body(): never { throw new Error('body touched'); }};
  }});
  await expect(fetch(url, request)).rejects.toThrow('redirect');
  expect(signal?.aborted).toBe(true);
});

test('untrusted destinations, methods and credential-bearing headers are rejected before dispatch', async () => {
  const fetch = createGitHubFetch({kind: 'verified', fetch: async () => { throw new Error('dispatched'); }});
  for (const target of ['http://api.github.com/user', 'https://api.github.com@evil.invalid/user', 'https://github.com/login/device', 'https://api.github.com/user?access_token=fixture']) {
    await expect(fetch(target, request)).rejects.toThrow('invalid');
  }
  await expect(fetch('https://github.com/login/device/code', {...request, method: 'POST', body: 'client_id=fixture'})).rejects.toThrow('invalid');
  await expect(fetch(url, {...request, headers: {...request.headers, Cookie: 'fixture'}})).rejects.toThrow('invalid');
});

test('repository object routes accept exact SHA-1 and SHA-256 lengths only', async () => {
  const fetch = createGitHubFetch({kind: 'verified', fetch: fetchFixture});
  for (const length of [40, 64]) {
    const hash = 'a'.repeat(length);
    for (const path of [`trees/${hash}?recursive=1`, `blobs/${hash}`]) {
      expect((await fetch(`https://api.github.com/repos/demo/fixture/git/${path}`, request)).status).toBe(304);
    }
  }
  for (const hash of ['a'.repeat(39), 'a'.repeat(41), 'a'.repeat(63), 'a'.repeat(65), 'z'.repeat(64)]) {
    await expect(fetch(`https://api.github.com/repos/demo/fixture/git/blobs/${hash}`, request)).rejects.toThrow('invalid');
  }
});

test('streams bytes lazily and sanitizes body errors', async () => {
  let pulls = 0;
  const fetch = createGitHubFetch({kind: 'verified', fetch: async url => ({
    status: 200, url, redirected: false, headers: new Headers(),
    body: new ReadableStream<Uint8Array>({pull(controller) {
      if (pulls++ === 0) controller.enqueue(Uint8Array.of(42));
      else controller.error(new Error('sensitive native diagnostic'));
    }}, {highWaterMark: 0}),
  })});
  const response = await fetch(url, request);
  expect(pulls).toBe(0);
  const reader = response.body!.getReader();
  expect((await reader.read()).value).toEqual(Uint8Array.of(42));
  await expect(reader.read()).rejects.toThrow('offline');
  reader.releaseLock();
});

test('aborting after headers cancels native body delivery', async () => {
  let nativeSignal: AbortSignal | undefined;
  const controller = new AbortController();
  const fetch = createGitHubFetch({kind: 'verified', fetch: async (url, init) => {
    nativeSignal = init.signal;
    return {status: 200, url, redirected: false, headers: new Headers(), body: new ReadableStream<Uint8Array>()};
  }});
  const response = await fetch(url, {...request, signal: controller.signal});
  const reader = response.body!.getReader();
  controller.abort('sensitive diagnostic');
  expect(nativeSignal?.aborted).toBe(true);
  await expect(reader.read()).rejects.toThrow('cancelled');
  reader.releaseLock();
});

test('releasing a reader before EOF stops the abandoned exchange immediately', async () => {
  let nativeSignal: AbortSignal | undefined;
  const controller = new AbortController();
  const fetch = createGitHubFetch({kind: 'verified', fetch: async (url, init) => {
    nativeSignal = init.signal;
    return {status: 200, url, redirected: false, headers: new Headers(), body: new ReadableStream<Uint8Array>()};
  }});
  const response = await fetch(url, {...request, signal: controller.signal});
  response.body!.getReader().releaseLock();
  expect(nativeSignal?.aborted).toBe(true);
});
