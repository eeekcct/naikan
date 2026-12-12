export interface GitHubClock {
  /** Monotonic milliseconds including device sleep. */
  now(): number;
  /** Unix milliseconds, for absolute expirations and Retry-After only. */
  wallNow(): number;
  after(ms: number, callback: () => void): () => void;
}

export interface GitHubRequest {
  method: 'GET' | 'POST';
  headers: Record<string, string>;
  redirect: 'manual';
  signal: AbortSignal;
  /** Per-request decoded success-body limit, enforced before crossing a native bridge. */
  maxBytes: number;
  body?: string;
}
export interface GitHubResponse {
  status: number;
  url?: string;
  redirected?: boolean;
  headers: { get(name: string): string | null };
  body: { getReader(): {
    read(): Promise<{done: boolean; value?: Uint8Array}>;
    cancel(): Promise<unknown>;
    releaseLock(): void;
  } } | null;
}
/** Must enforce manual redirects natively and stream decoded chunks, never buffer eagerly. */
export type GitHubFetch = (url: string, request: GitHubRequest) => Promise<GitHubResponse>;

export type GitHubErrorCode = 'invalid' | 'invalid-response' | 'redirect' | 'limit' | 'rate-limit' | 'offline' | 'timeout' | 'cancelled' | 'http' | 'locked' | 'denied' | 'storage' | 'identity' | 'unsupported' | 'busy';
export class GitHubError extends Error {
  constructor(readonly code: GitHubErrorCode, readonly status?: number, readonly retryAt?: number) {
    super(code);
    this.name = 'GitHubError';
  }
}
export const GITHUB_JSON_LIMIT = 8 * 1024 * 1024;
const FORBIDDEN_DIAGNOSTIC_LIMIT = 64 * 1024;
export const GITHUB_JSON = 'application/vnd.github+json';
export const GITHUB_RAW = 'application/vnd.github.raw+json';
export const GITHUB_API_VERSION = '2026-03-10';
const API = 'https://api.github.com';
const OAUTH = 'https://github.com';
const oauthPaths = {device: '/login/device/code', token: '/login/oauth/access_token'} as const;
const apiRoutes = /^\/(?:user(?:\/installations(?:\/[1-9]\d{0,15}\/repositories)?(?:\?per_page=100&page=[1-9]\d{0,3})?)?|repos\/[A-Za-z0-9-]+\/[A-Za-z0-9_.-]+(?:\/(?:commits|branches)\/[A-Za-z0-9_%~!'()*.-]+|\/git\/(?:trees\/(?:[a-f0-9]{40}|[a-f0-9]{64})(?:\?recursive=1)?|blobs\/(?:[a-f0-9]{40}|[a-f0-9]{64})))?)$/;
export function isGitHubApiPath(path: string): boolean { return apiRoutes.test(path); }
export interface GitHubGetOptions {
  maxBytes?: number;
  deadline?: number;
  signal?: AbortSignal;
  accept?: typeof GITHUB_JSON | typeof GITHUB_RAW;
  etag?: string;
  prefetch?: boolean;
  guard?: () => void;
  /** A single bounded retry is enabled by default (network/5xx only). */
  retry?: boolean;
}
export interface GitHubPayload { status: number; bytes: Uint8Array; link: string | null; etag: string | null }
export type JsonObject = Record<string, unknown>;
export function object(value: unknown): JsonObject {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) throw new GitHubError('invalid-response');
  return value as JsonObject;
}
export function jsonPayload(payload: GitHubPayload): unknown {
  try {
    if (payload.status === 304) throw new Error();
    return JSON.parse(new TextDecoder('utf-8', {fatal: true}).decode(payload.bytes)) as unknown;
  } catch { throw new GitHubError('invalid-response'); }
}
export function validId(value: unknown): value is number { return typeof value === 'number' && Number.isSafeInteger(value) && value > 0; }
export function safeEtag(value: string | null): value is string { return value !== null && value.length <= 512 && /^(?:W\/)?"[!#-~]*"$/.test(value); }

export class GitHubTransport {
  private cooldown = 0;
  private secondaryDelay = 60_000;
  private remaining: number | undefined;
  private active = 0;
  private prefetchActive = false;
  constructor(private readonly fetch: GitHubFetch, readonly clock: GitHubClock) {}
  get retryAt() { return this.cooldown; }
  get lowQuota() { return this.remaining !== undefined && this.remaining <= 10; }
  assertReady() {
    if (this.clock.now() < this.cooldown) throw new GitHubError('rate-limit', undefined, this.cooldown);
  }

  async get(path: string, token: string, options: GitHubGetOptions = {}): Promise<GitHubPayload> {
    const url = API + path;
    if (!isGitHubApiPath(path) || new URL(url).href !== url || !/^ghu_[a-zA-Z0-9_]+$/.test(token)) throw new GitHubError('invalid');
    const headers: Record<string, string> = {Accept: options.accept ?? GITHUB_JSON, Authorization: `Bearer ${token}`, 'X-GitHub-Api-Version': GITHUB_API_VERSION};
    if (options.etag && safeEtag(options.etag)) headers['If-None-Match'] = options.etag;
    const deadline = Math.min(options.deadline ?? Infinity, this.clock.now() + 15_000);
    try { return await this.send(url, 'GET', headers, {...options, deadline}); }
    catch (error) {
      if (options.retry === false || !(error instanceof GitHubError) || (error.code !== 'offline' && !(error.code === 'http' && (error.status ?? 0) >= 500))) throw error;
      await this.wait(250, deadline, options.signal);
      return this.send(url, 'GET', headers, {...options, deadline});
    }
  }

  async oauth(endpoint: keyof typeof oauthPaths, fields: Record<string, string>, options: Pick<GitHubGetOptions, 'deadline' | 'signal'> = {}): Promise<unknown> {
    if (!Object.hasOwn(oauthPaths, endpoint)) throw new GitHubError('invalid');
    const keys = Object.keys(fields).sort().join(',');
    if (!/^\w{1,128}(?:\.\w{1,128})?$/.test(fields.client_id ?? '') || (endpoint === 'device' ? keys !== 'client_id' : !(
      keys === 'client_id,device_code,grant_type' && fields.grant_type === 'urn:ietf:params:oauth:grant-type:device_code' && /^[A-Za-z0-9_]{1,512}$/.test(fields.device_code ?? '') ||
      keys === 'client_id,grant_type,refresh_token' && fields.grant_type === 'refresh_token' && /^ghr_[A-Za-z0-9_]+$/.test(fields.refresh_token ?? '')
    ))) throw new GitHubError('invalid');
    const result = await this.send(OAUTH + oauthPaths[endpoint], 'POST', {Accept: 'application/json', 'Content-Type': 'application/x-www-form-urlencoded'}, {...options, maxBytes: 64 * 1024}, new URLSearchParams(fields).toString());
    return jsonPayload(result);
  }

  private wait(ms: number, deadline: number, signal?: AbortSignal): Promise<void> {
    if (signal?.aborted) return Promise.reject(new GitHubError('cancelled'));
    if (this.clock.now() + ms >= deadline) return Promise.reject(new GitHubError('timeout'));
    return new Promise((resolve, reject) => {
      const cleanup = () => signal?.removeEventListener('abort', abort);
      const abort = () => { cancel(); cleanup(); reject(new GitHubError('cancelled')); };
      const cancel = this.clock.after(ms, () => { cleanup(); resolve(); });
      signal?.addEventListener('abort', abort, {once: true});
    });
  }

  private async send(url: string, method: GitHubRequest['method'], headers: Record<string, string>, options: GitHubGetOptions, body?: string): Promise<GitHubPayload> {
    options.guard?.();
    this.assertReady();
    if (options.signal?.aborted) throw new GitHubError('cancelled');
    const deadline = Math.min(this.clock.now() + 15_000, options.deadline ?? Infinity);
    if (deadline <= this.clock.now()) throw new GitHubError('timeout');
    const maxBytes = options.maxBytes ?? GITHUB_JSON_LIMIT;
    if (!Number.isSafeInteger(maxBytes) || maxBytes < 0 || maxBytes > (headers.Accept === GITHUB_RAW ? 10 * 1024 * 1024 : GITHUB_JSON_LIMIT)) throw new GitHubError('invalid');
    if (this.active >= 2 || (options.prefetch && (this.prefetchActive || this.lowQuota))) throw new GitHubError('busy');
    const controller = new AbortController();
    let stop!: (error: GitHubError) => void;
    const interrupted = new Promise<never>((_, reject) => { stop = error => { reject(error); controller.abort(); }; });
    const onAbort = () => stop(new GitHubError('cancelled'));
    const check = () => {
      if (options.signal?.aborted) throw new GitHubError('cancelled');
      if (this.clock.now() >= deadline) throw new GitHubError('timeout');
      options.guard?.();
    };
    const timer = this.clock.after(deadline - this.clock.now(), () => stop(new GitHubError('timeout')));
    options.signal?.addEventListener('abort', onAbort, {once: true});
    this.active++;
    if (options.prefetch) this.prefetchActive = true;
    let reader: ReturnType<NonNullable<GitHubResponse['body']>['getReader']> | undefined;
    let consumed = false;
    let forbidden = false;
    // Dispatch through a microtask so even a synchronous adapter exception is sanitized.
    try {
      const response = await Promise.race([interrupted, Promise.resolve().then(() => {
        check();
        this.assertReady();
        return this.fetch(url, {method, headers, redirect: 'manual', signal: controller.signal, maxBytes, ...(body === undefined ? {} : {body})});
      })]);
      check();
      const {status} = response;
      if (response.redirected || (response.url && response.url !== url) || status === 0 || (status >= 300 && status < 400 && status !== 304)) throw new GitHubError('redirect', status);
      forbidden = status === 403;
      const remaining = response.headers.get('X-RateLimit-Remaining');
      if (remaining !== null && /^\d+$/.test(remaining)) this.remaining = Number(remaining);
      if (status === 429 || (status === 403 && (remaining === '0' || response.headers.get('Retry-After') !== null))) this.rateLimited(response.headers, status);
      if (status !== 200 && status !== 304 && status !== 403) throw new GitHubError('http', status);
      let bytes = new Uint8Array(0);
      if (status !== 304) {
        // A blob's success budget must not prevent reading a bounded rate-limit diagnostic.
        const limit = status === 403 ? FORBIDDEN_DIAGNOSTIC_LIMIT : maxBytes;
        const overflow = status === 403 ? 'invalid-response' : 'limit';
        const length = response.headers.get('Content-Length');
        const encoding = response.headers.get('Content-Encoding');
        if ((!encoding || encoding === 'identity') && length !== null && /^\d+$/.test(length) && Number(length) > limit) throw new GitHubError(overflow, status);
        if (!response.body) throw new GitHubError('invalid-response', status);
        reader = response.body.getReader();
        const chunks: Uint8Array[] = [];
        let size = 0;
        for (;;) {
          const part = await Promise.race([interrupted, reader.read()]);
          check();
          if (part.done) break;
          if (!part.value || part.value.byteLength === 0) continue;
          size += part.value.byteLength;
          if (size > limit) throw new GitHubError(overflow, status);
          chunks.push(part.value.slice());
        }
        bytes = new Uint8Array(size);
        let offset = 0;
        for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.length; }
        consumed = true;
      }
      if (status === 403) {
        let message: unknown;
        try { message = object(jsonPayload({status, bytes, etag: null, link: null})).message; }
        catch { throw new GitHubError('invalid-response', status); }
        if (typeof message !== 'string' || !message.trim()) throw new GitHubError('invalid-response', status);
        if (/secondary rate limit|abuse detection/i.test(message)) this.rateLimited(response.headers, status);
        throw new GitHubError('http', status);
      }
      if (status === 200) this.secondaryDelay = 60_000;
      check();
      return {status, bytes, etag: response.headers.get('ETag'), link: response.headers.get('Link')};
    } catch (error) {
      if (error instanceof GitHubError) {
        if (forbidden && error.code === 'timeout') throw new GitHubError('timeout', 403);
        if (forbidden && (error.code === 'limit' || error.code === 'invalid-response')) throw new GitHubError('invalid-response', 403);
        if (!forbidden || error.code !== 'offline') throw error;
      }
      throw forbidden ? new GitHubError('invalid-response', 403) : new GitHubError('offline');
    } finally {
      timer();
      options.signal?.removeEventListener('abort', onAbort);
      if (!consumed) controller.abort();
      try {
        if (reader && !consumed) void reader.cancel().catch(() => {});
        reader?.releaseLock();
      } catch { /* a native stream can already be closed */ }
      this.active--;
      if (options.prefetch) this.prefetchActive = false;
    }
  }

  private rateLimited(headers: GitHubResponse['headers'], status: number): never {
    const wall = this.clock.wallNow();
    const after = headers.get('Retry-After');
    const reset = headers.get('X-RateLimit-Reset');
    const retry = after === null ? NaN : /^\d+$/.test(after) ? Number(after) * 1000 : Date.parse(after) - wall;
    const primary = headers.get('X-RateLimit-Remaining') === '0' && reset !== null && /^\d+$/.test(reset) ? Number(reset) * 1000 - wall : NaN;
    const delay = Math.max(Number.isFinite(retry) ? retry : 0, Number.isFinite(primary) ? primary : 0);
    this.cooldown = Math.max(this.cooldown, this.clock.now() + (delay || this.secondaryDelay));
    if (delay === 0) this.secondaryDelay = Math.min(this.secondaryDelay * 2, 900_000);
    throw new GitHubError('rate-limit', status, this.cooldown);
  }
}
