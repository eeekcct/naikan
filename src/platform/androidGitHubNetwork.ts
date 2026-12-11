import {GitHubError, type GitHubRequest, type GitHubResponse} from '../core/githubTransport';

export interface AndroidGitHubModule {
  open(url: string, method: string, headers: Record<string, string>, maxBytes: number, body: string | null): number;
  start(id: number, read: boolean): void;
  take(id: number): unknown;
  finish(id: number): void;
  abort(id: number): void;
}

const headers = ['content-length', 'content-encoding', 'etag', 'link', 'retry-after', 'x-ratelimit-remaining', 'x-ratelimit-reset'];
const errors = {ERR_NAIKAN_LIMIT: 'limit', ERR_NAIKAN_INVALID: 'invalid', ERR_NAIKAN_RESPONSE: 'invalid-response',
  ERR_NAIKAN_REDIRECT: 'redirect', ERR_NAIKAN_BUSY: 'busy', ERR_NAIKAN_UNSUPPORTED: 'unsupported'} as const;

function record(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function decodeChunk(wire: unknown): Uint8Array {
  if (typeof wire !== 'string' || wire.length < 2 || wire.length > 2 * 8192 || wire.length % 2 || /[^0-9a-f]/.test(wire)) {
    throw new GitHubError('invalid-response');
  }
  const bytes = new Uint8Array(wire.length / 2);
  const nibble = (index: number) => {
    const code = wire.charCodeAt(index);
    return code <= 57 ? code - 48 : code - 87;
  };
  for (let i = 0; i < bytes.length; i++) bytes[i] = (nibble(i * 2) << 4) | nibble(i * 2 + 1);
  return bytes;
}

/** Native owns the cap and call lifetime; only an allowlisted header block and one pull-sized chunk cross at a time. */
export function createAndroidGitHubBackend(bridge: AndroidGitHubModule) {
  return async (url: string, request: GitHubRequest): Promise<GitHubResponse> => {
    const failure = (error: unknown) => {
      if (request.signal.aborted) return new GitHubError('cancelled');
      if (error instanceof GitHubError) return new GitHubError(error.code);
      const code = record(error) ? error.code : null;
      return new GitHubError(typeof code === 'string' && Object.hasOwn(errors, code) ? errors[code as keyof typeof errors] : 'offline');
    };
    if (request.signal.aborted) throw new GitHubError('cancelled');
    let id: number;
    try { id = bridge.open(url, request.method, request.headers, request.maxBytes, request.body ?? null); }
    catch (error) { throw failure(error); }
    if (!Number.isSafeInteger(id) || id < 1) throw new GitHubError('invalid-response');
    let closed = false;
    const close = (cancel: boolean) => {
      if (closed) return;
      closed = true;
      request.signal.removeEventListener('abort', abort);
      if (cancel) { try { bridge.abort(id); } catch { /* Native deadline is the backstop. */ } }
    };
    const abort = () => close(true);
    const check = () => { if (closed || request.signal.aborted) throw new GitHubError('cancelled'); };
    const pull = async (read: boolean): Promise<unknown> => {
      check();
      bridge.start(id, read);
      for (;;) {
        check();
        const delivery = bridge.take(id);
        if (delivery !== null) {
          // The native slot stays charged until the synchronous payload has crossed the bridge.
          bridge.finish(id);
          if (!record(delivery)) throw new GitHubError('invalid-response');
          if (Object.hasOwn(delivery, 'code')) throw delivery;
          if (!Object.hasOwn(delivery, 'value')) throw new GitHubError('invalid-response');
          return delivery.value;
        }
        // Wait without queuing native calls or native-to-JS payload callbacks.
        await new Promise<void>(resolve => setTimeout(resolve, 4));
      }
    };
    request.signal.addEventListener('abort', abort, {once: true});
    try {
      const result = await pull(false);
      check();
      if (!record(result) || typeof result.status !== 'number' || !Number.isInteger(result.status) ||
          result.status < 200 || result.status > 599 || !record(result.headers) || typeof result.hasBody !== 'boolean') throw new GitHubError('invalid-response');
      const safe = new Map<string, string>();
      for (const name of headers) {
        if (!Object.hasOwn(result.headers, name)) continue;
        const value = result.headers[name];
        if (typeof value !== 'string' || !value.startsWith('~') || value.length > 16_385) throw new GitHubError('invalid-response');
        safe.set(name, value.slice(1));
      }
      let readerTaken = false;
      let reading = false;
      let done = false;
      if (!result.hasBody) abort();
      return {status: result.status, url, redirected: false, headers: {get: name => safe.get(name.toLowerCase()) ?? null},
        body: result.hasBody ? {getReader() {
          if (readerTaken) throw new GitHubError('invalid-response');
          readerTaken = true;
          return {
            async read() {
              if (done) return {done: true};
              if (reading) throw new GitHubError('invalid-response');
              reading = true;
              try {
                const wire = await pull(true);
                check();
                if (wire === null) { done = true; close(false); return {done: true}; }
                return {done: false, value: decodeChunk(wire)};
              } catch (error) { abort(); throw failure(error); }
              finally { reading = false; }
            },
            async cancel() { abort(); },
            releaseLock() { abort(); },
          };
        }} : null};
    } catch (error) { abort(); throw failure(error); }
  };
}
