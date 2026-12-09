import {GitHubError, type GitHubFetch, type GitHubRequest, type GitHubResponse} from '../core/githubTransport';

type NativeRequest = GitHubRequest & {credentials: 'omit'};
type BackendFetch = (url: string, init: NativeRequest) => Promise<GitHubResponse>;
/** Only release-owned wiring may mark a backend verified; never use a user/remote setting. */
export type GitHubFetchBackend = {kind: 'unverified'; fetch?: BackendFetch} | {kind: 'verified'; fetch: BackendFetch};

const responseHeaders = new Set(['content-length', 'content-encoding', 'etag', 'link', 'retry-after', 'x-ratelimit-remaining', 'x-ratelimit-reset']);
const apiHeaders = new Set(['accept', 'authorization', 'x-github-api-version', 'if-none-match']);
const oauthHeaders = new Set(['accept', 'content-type']);
const apiRoute = /^\/(?:user(?:\/installations(?:\/[1-9]\d{0,15}\/repositories)?(?:\?per_page=100&page=[1-9]\d{0,3})?)?|repos\/[A-Za-z0-9-]+\/[A-Za-z0-9_.-]+(?:\/(?:commits|branches)\/[A-Za-z0-9_%~!'()*.-]+|\/git\/(?:trees\/(?:[a-f0-9]{40}|[a-f0-9]{64})(?:\?recursive=1)?|blobs\/(?:[a-f0-9]{40}|[a-f0-9]{64})))?)$/;

function requestHeaders(url: string, request: GitHubRequest): Record<string, string> {
  let target: URL;
  try { target = new URL(url); } catch { throw new GitHubError('invalid'); }
  if (target.href !== url || target.hash || target.username || target.password || request.redirect !== 'manual') throw new GitHubError('invalid');
  const api = target.origin === 'https://api.github.com' && request.method === 'GET' && request.body === undefined &&
    apiRoute.test(target.pathname + target.search);
  const oauth = target.origin === 'https://github.com' && request.method === 'POST' && typeof request.body === 'string' &&
    (target.pathname === '/login/device/code' || target.pathname === '/login/oauth/access_token') && !url.includes('?');
  if ((!api && !oauth) || url.endsWith('?') || url.endsWith('#')) throw new GitHubError('invalid');
  const allowed = api ? apiHeaders : oauthHeaders;
  const headers: Record<string, string> = {};
  const seen = new Set<string>();
  for (const [key, value] of Object.entries(request.headers)) {
    const name = key.toLowerCase();
    if (!allowed.has(name) || seen.has(name) || typeof value !== 'string' || /[^\x20-\x7e]/.test(value) ||
        (name === 'authorization' && !/^Bearer ghu_[A-Za-z0-9_]+$/.test(value))) throw new GitHubError('invalid');
    seen.add(name);
    headers[key] = value;
  }
  return headers;
}

/** The core owns deadlines, limits and retries. The native backend owns redirect prevention. */
export function createGitHubFetch(backend: GitHubFetchBackend): GitHubFetch {
  const nativeFetch = backend.kind === 'verified' ? backend.fetch : undefined;
  return async (url, request) => {
    if (!nativeFetch) throw new GitHubError('unsupported');
    const headers = requestHeaders(url, request);
    if (request.signal.aborted) throw new GitHubError('cancelled');
    const controller = new AbortController();
    const abort = () => { controller.abort(); cleanup(); };
    const cleanup = () => request.signal.removeEventListener('abort', abort);
    request.signal.addEventListener('abort', abort, {once: true});
    const networkError = () => new GitHubError(request.signal.aborted ? 'cancelled' : 'offline');
    let response: GitHubResponse;
    try {
      response = await nativeFetch(url, {method: request.method, headers, redirect: 'manual', credentials: 'omit', signal: controller.signal,
        ...(request.body === undefined ? {} : {body: request.body})});
    } catch { abort(); throw networkError(); }
    try {
      if (request.signal.aborted) throw new GitHubError('cancelled');
      const {status} = response;
      // Defense in depth: this can detect a backend anomaly, not prevent a redirect already sent.
      if (response.redirected !== false || response.url !== url || status === 0 || (status >= 300 && status < 400 && status !== 304)) throw new GitHubError('redirect');
      if (!Number.isInteger(status) || status < 200 || status > 599) throw new GitHubError('invalid-response');
      const safeHeaders: GitHubResponse['headers'] = {get(name) {
        if (!responseHeaders.has(name.toLowerCase())) return null;
        try { return response.headers.get(name); } catch { abort(); throw networkError(); }
      }};
      const stream = status === 304 ? null : response.body;
      if (stream && typeof stream.getReader !== 'function') throw new GitHubError('unsupported');
      if (!stream) abort();
      const body: GitHubResponse['body'] = stream && {getReader() {
        if (controller.signal.aborted) throw networkError();
        try {
          const reader = stream.getReader();
          return {
            async read() {
              if (controller.signal.aborted) throw networkError();
              try {
                const part = await reader.read();
                if (controller.signal.aborted) throw networkError();
                if (part.done) cleanup();
                return part;
              } catch { abort(); throw networkError(); }
            },
            async cancel() { abort(); try { await reader.cancel(); } catch { /* native request already stopped */ } },
            releaseLock() { try { reader.releaseLock(); } catch { abort(); throw networkError(); } },
          };
        } catch { abort(); throw networkError(); }
      }};
      return {status, url, redirected: false, headers: safeHeaders, body};
    } catch (error) {
      abort();
      // Do not forward errors that could carry native request/response diagnostics.
      if (error instanceof GitHubError) throw new GitHubError(error.code);
      throw networkError();
    }
  };
}
