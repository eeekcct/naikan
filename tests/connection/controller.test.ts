import { expect, test } from 'bun:test';
import { ConnectionController } from '../../src/connection/controller';
import { DeviceFlow, DEVICE_VERIFICATION_URL } from '../../src/core/githubDevice';
import { GitHubTransport, type GitHubFetch } from '../../src/core/githubTransport';
import { GitHubSession } from '../../src/core/session';
import { clock, deferred, json } from '../auth/helpers';
import { inventory, setupStorage } from '../auth/sessionFixtures';

const clientId = 'Iv1.synthetic';
const device = {device_code: 'fixture_device', user_code: 'ABCD-EFGH', verification_uri: DEVICE_VERIFICATION_URL, interval: 5, expires_in: 60};
const issued = {access_token: 'ghu_first', refresh_token: 'ghr_first', expires_in: 3600, refresh_token_expires_in: 7200, token_type: 'bearer'};

async function setup(fetch: GitHubFetch = async url => inventory(url) ?? json(url.endsWith('/code') ? device : issued), open?: (url: string) => Promise<unknown>) {
  const time = clock();
  const calls: string[] = [];
  const opened: string[] = [];
  const listeners = new Set<(active: boolean) => void>();
  let foreground = true;
  const transport = new GitHubTransport((url, req) => { calls.push(url); return fetch(url, req); }, time);
  const store = setupStorage();
  const session = new GitHubSession(transport, store.storage);
  await session.startup();
  const controller = new ConnectionController({
    clock: time, flow: new DeviceFlow(transport), session,
    appState: {
      isActive: () => foreground,
      subscribe(listener) { listeners.add(listener); return () => { listeners.delete(listener); }; },
    },
    async openBrowser(url) { opened.push(url); await open?.(url); },
  });
  const detach = controller.attach();
  return {
    time, controller, calls, opened, session, store, detach, listeners,
    async foreground(active: boolean) {
      foreground = active;
      const work = session.setForeground(active);
      for (const listener of listeners) listener(active);
      await work;
    },
  };
}

async function settle() { for (let i = 0; i < 100; i++) await Promise.resolve(); }

test('connect and browser launch require separate user actions; codes and tokens never leave their boundary', async () => {
  const { controller, calls, opened, time, session, store, detach } = await setup();
  const observed: unknown[] = [];
  controller.subscribe(() => observed.push(controller.getSnapshot()));
  expect(calls).toEqual([]);
  await controller.start('');
  expect(controller.getSnapshot().kind).toBe('unconfigured');
  expect(calls).toEqual([]);
  await controller.start(clientId);
  expect(controller.getSnapshot()).toMatchObject({kind: 'waiting', userCode: 'ABCD-EFGH', remainingSeconds: 60});
  expect(opened).toEqual([]);
  await controller.openVerification();
  expect(opened).toEqual([DEVICE_VERIFICATION_URL]);
  time.advance(4999);
  expect(calls).toHaveLength(1);
  time.advance(1);
  await settle();
  expect(controller.getSnapshot().kind).toBe('authorized');
  expect(session.status).toBe('authorized');
  expect(store.record()?.clientId).toBe(clientId);
  expect(JSON.stringify(observed)).not.toMatch(/fixture_device|ghu_first|ghr_first/);
  detach();
});

test('common secret formats and numeric App IDs never reach the transport', async () => {
  const { controller, calls, detach } = await setup();
  for (const invalid of ['12345', 'a'.repeat(40), 'ghp_fixture', 'ghu_fixture', 'github_pat_fixture', 'not a client id', `${clientId}\n`]) {
    await controller.start(invalid);
    expect(controller.getSnapshot().kind).toBe('invalid-client-id');
  }
  expect(calls).toEqual([]);
  detach();
});

test('cancel wins while the display still offers cancellation, even if polling has just resolved', async () => {
  const time = clock();
  let finishPoll!: () => void;
  let connected = false;
  const flow = {
    state: {kind: 'idle'} as DeviceFlow['state'],
    setForeground() {},
    async start() { this.state = {kind: 'waiting', userCode: device.user_code, verificationUrl: DEVICE_VERIFICATION_URL, nextPollAt: 5000, expiresAt: 60000}; },
    async poll() {
      await new Promise<void>(resolve => { finishPoll = resolve; });
      this.state = {kind: 'authorized'};
      queueMicrotask(() => controller.cancel());
      return {clientId, pair: {accessToken: 'ghu_first', refreshToken: 'ghr_first', issuedAt: 0, accessExpiresAt: 60000, refreshExpiresAt: 120000}};
    },
    cancel() { this.state = {kind: 'cancelled'}; },
  };
  const controller = new ConnectionController({flow, clock: time,
    session: {status: 'authorized', async connect() { connected = true; }},
    appState: {isActive: () => true, subscribe: () => () => {}}, async openBrowser() {},
  });
  const detach = controller.attach();
  await controller.start(clientId);
  time.advance(5000);
  finishPoll();
  await settle();
  expect(controller.getSnapshot().kind).toBe('cancelled');
  expect(connected).toBe(false);
  detach();
});

test('background hides the code and aborts an active request; foreground honors the next deadline', async () => {
  const entered = deferred<AbortSignal>();
  const late = deferred<Response>();
  let polls = 0;
  const { controller, calls, time, foreground, detach } = await setup(async (url, req) => {
    if (url.endsWith('/code')) return json(device);
    polls++;
    if (polls === 1) { entered.resolve(req.signal); return late.promise; }
    return json({error: 'authorization_pending'});
  });
  await controller.start(clientId);
  time.advance(5000);
  const signal = await entered.promise;
  await foreground(false);
  expect(signal.aborted).toBe(true);
  expect(controller.getSnapshot()).toEqual({kind: 'paused', canStart: false});
  time.advance(2000);
  await foreground(true);
  expect(controller.getSnapshot()).toMatchObject({kind: 'waiting', remainingSeconds: 53});
  late.resolve(json(issued));
  await settle();
  expect(calls).toHaveLength(2);
  time.advance(3000);
  await settle();
  expect(calls).toHaveLength(3);
  expect(controller.getSnapshot().kind).toBe('waiting');
  detach();
});

test('expiry wins over a next poll deadline after slow_down, even across sleep', async () => {
  const { controller, calls, time, foreground, opened, detach } = await setup(async url =>
    json(url.endsWith('/code') ? {...device, expires_in: 12} : {error: 'slow_down', interval: 20}));
  await controller.start(clientId);
  time.advance(5000);
  await settle();
  expect(controller.getSnapshot()).toMatchObject({kind: 'waiting', remainingSeconds: 7});
  await foreground(false);
  time.advance(20000);
  await foreground(true);
  await controller.openVerification();
  expect(controller.getSnapshot()).toEqual({kind: 'expired', canStart: true});
  expect(calls).toHaveLength(2);
  expect(opened).toEqual([]);
  detach();
});

test('only a completed session can produce the empty or authorized outcomes', async () => {
  const good = await setup(async url => inventory(url, []) ?? json(url.endsWith('/code') ? device : issued));
  await good.controller.start(clientId);
  good.time.advance(5000);
  await settle();
  expect(good.controller.getSnapshot().kind).toBe('empty');
  good.detach();

  const denied = await setup(async url => json(url.endsWith('/code') ? device : {error: 'access_denied'}));
  await denied.controller.start(clientId);
  denied.time.advance(5000);
  await settle();
  expect(denied.controller.getSnapshot().kind).toBe('denied');
  expect(denied.store.record()).toBeNull();
  denied.detach();

  const fail = await setup(async url => url.endsWith('/user') ? json({message: 'raw error'}, {status: 403}) : json(url.endsWith('/code') ? device : issued));
  await fail.controller.start(clientId);
  fail.time.advance(5000);
  await settle();
  expect(fail.controller.getSnapshot()).toEqual({kind: 'failed', stage: 'session', canStart: true});
  expect(fail.store.record()).toBeNull();
  fail.detach();
});

test('unmount cancels the challenge, removes the lifecycle subscription and invalidates late browser work', async () => {
  const browser = deferred<void>();
  const { controller, listeners, opened, calls, time, detach } = await setup(undefined, () => browser.promise);
  await controller.start(clientId);
  const opening = controller.openVerification();
  await controller.openVerification();
  expect(opened).toEqual([DEVICE_VERIFICATION_URL]);
  detach();
  expect(listeners.size).toBe(0);
  time.advance(20000);
  browser.resolve();
  await opening;
  expect(controller.getSnapshot()).toEqual({kind: 'idle', canStart: false});
  expect(calls).toHaveLength(1);
  const detachAgain = controller.attach();
  expect(controller.getSnapshot()).toEqual({kind: 'idle', canStart: true});
  detachAgain();
});
