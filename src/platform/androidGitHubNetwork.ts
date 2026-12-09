import {GitHubError, type GitHubRequest, type GitHubResponse} from '../core/githubTransport';

export interface AndroidGitHubModule {
  open(url: string, method: string, headers: Record<string, string>, maxBytes: number, body: string | null): number;
  response(id: number): Promise<unknown>;
  read(id: number): Promise<unknown>;
  abort(id: number): void;
}

const headers = ['content-length', 'content-encoding', 'etag', 'link', 'retry-after', 'x-ratelimit-remaining', 'x-ratelimit-reset'];
const errors = {ERR_NAIKAN_LIMIT: 'limit', ERR_NAIKAN_INVALID: 'invalid', ERR_NAIKAN_RESPONSE: 'invalid-response',
  ERR_NAIKAN_BUSY: 'busy', ERR_NAIKAN_UNSUPPORTED: 'unsupported'} as const;

function record(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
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
    request.signal.addEventListener('abort', abort, {once: true});
    try {
      check();
      const result = await bridge.response(id);
      check();
      if (!record(result) || typeof result.status !== 'number' || !Number.isInteger(result.status) ||
          result.status < 200 || result.status > 599 || !record(result.headers) || typeof result.hasBody !== 'boolean') throw new GitHubError('invalid-response');
      const safe = new Map<string, string>();
      for (const name of headers) {
        const value = result.headers[name];
        if (typeof value === 'string' && value.length <= 16_384) safe.set(name, value);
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
                check();
                const bytes = await bridge.read(id);
                check();
                if (bytes === null) { done = true; close(false); return {done: true}; }
                if (!(bytes instanceof Uint8Array) || bytes.byteLength < 1 || bytes.byteLength > 8192) throw new GitHubError('invalid-response');
                return {done: false, value: bytes};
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
