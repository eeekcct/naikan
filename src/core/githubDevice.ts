import { GitHubError, GitHubTransport, object, type GitHubClock } from './githubTransport';

export const DEVICE_VERIFICATION_URL = 'https://github.com/login/device';
export interface TokenPair {
  readonly accessToken: string;
  readonly refreshToken: string;
  readonly issuedAt: number;
  readonly accessExpiresAt: number;
  readonly refreshExpiresAt: number;
}
export interface DeviceAuthorization { readonly clientId: string; readonly pair: TokenPair }
export function validClientId(value: unknown): value is string {
  return typeof value === 'string' && /^\w{1,128}(?:\.\w{1,128})?$/.test(value);
}
export function validPair(value: unknown): value is TokenPair {
  if (!value || typeof value !== 'object') return false;
  const p = value as TokenPair;
  return typeof p.accessToken === 'string' && /^ghu_[a-zA-Z0-9_]{1,512}$/.test(p.accessToken) &&
    typeof p.refreshToken === 'string' && /^ghr_[a-zA-Z0-9_]{1,512}$/.test(p.refreshToken) &&
    [p.issuedAt, p.accessExpiresAt, p.refreshExpiresAt].every(Number.isSafeInteger) &&
    p.accessExpiresAt > p.issuedAt && p.refreshExpiresAt > p.issuedAt;
}
function milliseconds(seconds: unknown, cap: number): number {
  if (typeof seconds !== 'number' || !Number.isSafeInteger(seconds) || seconds < 1 || seconds > cap) throw new GitHubError('invalid-response');
  return seconds * 1000;
}
export function parseTokenPair(value: unknown, clock: GitHubClock, startedAt: {wall: number; elapsed: number}): TokenPair {
  const data = object(value);
  const issuedAt = Math.floor(Math.min(startedAt.wall, clock.wallNow() - (clock.now() - startedAt.elapsed)));
  const pair = {accessToken: data.access_token, refreshToken: data.refresh_token, issuedAt,
    accessExpiresAt: issuedAt + milliseconds(data.expires_in, 28_800),
    refreshExpiresAt: issuedAt + milliseconds(data.refresh_token_expires_in, 15_897_600)};
  if (Object.hasOwn(data, 'error') || data.token_type !== 'bearer' || !validPair(pair)) throw new GitHubError('invalid-response');
  return Object.freeze(pair);
}

export type DeviceState =
  | { readonly kind: 'idle' | 'unconfigured' | 'starting' | 'authorized' | 'denied' | 'expired' | 'cancelled' }
  | { readonly kind: 'failed'; readonly reason: GitHubError['code'] }
  | { readonly kind: 'waiting'; readonly userCode: string; readonly expiresAt: number; readonly nextPollAt: number; readonly verificationUrl: typeof DEVICE_VERIFICATION_URL };
interface Challenge { clientId: string; deviceCode: string; userCode: string; expiresAt: number; nextPollAt: number; interval: number }

/** Drive poll() when foregrounded, at state.nextPollAt. It never starts an overlapping request. */
export class DeviceFlow {
  private current: DeviceState = {kind: 'idle'};
  private challenge?: Challenge;
  private inFlight?: AbortController;
  private foreground = true;
  private attempt = 0;
  constructor(private readonly transport: GitHubTransport) {}
  get state(): DeviceState { this.expire(); return this.current; }

  async start(clientId: string): Promise<void> {
    if (!this.foreground || this.inFlight) return;
    if (!clientId) { this.finish({kind: 'unconfigured'}); return; }
    if (!validClientId(clientId)) { this.finish({kind: 'failed', reason: 'invalid'}); return; }
    const attempt = ++this.attempt;
    this.challenge = undefined;
    this.current = {kind: 'starting'};
    const controller = this.inFlight = new AbortController();
    const startedAt = this.transport.clock.now();
    try {
      const response = object(await this.transport.oauth('device', {client_id: clientId}, {signal: controller.signal}));
      if (!this.adopt(attempt, controller)) return;
      const {device_code, user_code, verification_uri, expires_in, interval} = response;
      if (typeof device_code !== 'string' || !/^[A-Za-z0-9_]{1,512}$/.test(device_code) || typeof user_code !== 'string' || !/^[A-Z0-9]{4}-[A-Z0-9]{4}$/.test(user_code) || verification_uri !== DEVICE_VERIFICATION_URL) throw new GitHubError('invalid-response');
      const wait = milliseconds(interval, 900);
      this.challenge = {clientId, deviceCode: device_code, userCode: user_code, expiresAt: startedAt + milliseconds(expires_in, 900), nextPollAt: this.transport.clock.now() + wait, interval: wait};
      this.publish(this.challenge);
      this.expire();
    } catch (error) {
      if (this.adopt(attempt, controller)) this.finish({kind: 'failed', reason: error instanceof GitHubError ? error.code : 'invalid-response'});
    } finally { if (this.inFlight === controller) this.inFlight = undefined; }
  }

  async poll(): Promise<DeviceAuthorization | undefined> {
    this.expire();
    const c = this.challenge;
    if (!c || !this.foreground || this.inFlight || this.transport.clock.now() < c.nextPollAt) return;
    const attempt = this.attempt;
    const controller = this.inFlight = new AbortController();
    const startedAt = {wall: this.transport.clock.wallNow(), elapsed: this.transport.clock.now()};
    c.nextPollAt = startedAt.elapsed + c.interval;
    this.publish(c);
    try {
      const response = object(await this.transport.oauth('token', {client_id: c.clientId, device_code: c.deviceCode, grant_type: 'urn:ietf:params:oauth:grant-type:device_code'}, {signal: controller.signal, deadline: c.expiresAt}));
      this.expire();
      if (!this.adopt(attempt, controller)) return;
      switch (response.error) {
        case 'authorization_pending': return;
        case 'slow_down': {
          c.interval = Math.max(c.interval + 5000, response.interval === undefined ? 0 : milliseconds(response.interval, 900));
          c.nextPollAt = this.transport.clock.now() + c.interval;
          this.publish(c);
          return;
        }
        case 'access_denied': this.finish({kind: 'denied'}); return;
        case 'expired_token': this.finish({kind: 'expired'}); return;
        default: {
          const pair = parseTokenPair(response, this.transport.clock, startedAt);
          this.finish({kind: 'authorized'});
          return {clientId: c.clientId, pair};
        }
      }
    } catch (error) {
      this.expire();
      if (!this.adopt(attempt, controller)) return;
      const reason = error instanceof GitHubError ? error.code : 'invalid-response';
      if (reason === 'timeout' || reason === 'offline' || reason === 'rate-limit' || reason === 'busy' || (error instanceof GitHubError && reason === 'http' && (error.status ?? 0) >= 500)) {
        c.nextPollAt = Math.max(this.transport.clock.now() + c.interval, this.transport.retryAt);
        this.publish(c);
      } else this.finish({kind: 'failed', reason});
    } finally { if (this.inFlight === controller) this.inFlight = undefined; }
  }

  setForeground(foreground: boolean) {
    this.foreground = foreground;
    if (!foreground) {
      this.inFlight?.abort();
      if (this.current.kind === 'starting') this.finish({kind: 'cancelled'});
    }
    this.expire();
  }
  cancel() { this.finish({kind: 'cancelled'}); }
  private adopt(attempt: number, controller: AbortController) { return this.attempt === attempt && this.foreground && !controller.signal.aborted; }
  private publish(c: Challenge) { this.current = {kind: 'waiting', userCode: c.userCode, expiresAt: c.expiresAt, nextPollAt: c.nextPollAt, verificationUrl: DEVICE_VERIFICATION_URL}; }
  private expire() { if (this.challenge && this.transport.clock.now() >= this.challenge.expiresAt) this.finish({kind: 'expired'}); }
  private finish(state: DeviceState) { this.attempt++; this.inFlight?.abort(); this.challenge = undefined; this.current = state; }
}
