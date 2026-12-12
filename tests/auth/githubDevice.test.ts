import { expect, test } from 'bun:test';
import { DeviceFlow, DEVICE_VERIFICATION_URL } from '../../src/core/githubDevice';
import { GitHubTransport } from '../../src/core/githubTransport';
import { clock, deferred, json } from './helpers';

const challenge = {device_code: 'fixture_device', user_code: 'ABCD-EFGH', verification_uri: DEVICE_VERIFICATION_URL, interval: 5, expires_in: 60};
const issued = {access_token: 'ghu_first', refresh_token: 'ghr_first', expires_in: 3600, refresh_token_expires_in: 7200, token_type: 'bearer'};

test('device flow exposes only display code and fixed browser destination', async () => {
  const time = clock();
  const flow = new DeviceFlow(new GitHubTransport(async (url, req) => {
    expect(url).toBe('https://github.com/login/device/code');
    expect(req.body).toBe('client_id=Iv1.synthetic');
    return json(challenge);
  }, time));
  await flow.start('Iv1.synthetic');
  expect(flow.state).toEqual({kind: 'waiting', userCode: 'ABCD-EFGH', expiresAt: 60000, nextPollAt: 5000, verificationUrl: DEVICE_VERIFICATION_URL});
});

test('device flow gates polling, increases interval on slow_down, and issues memory-only pair once', async () => {
  const time = clock();
  let calls = 0;
  const flow = new DeviceFlow(new GitHubTransport(async (_url, req) => {
    calls++;
    if (calls === 1) return json(challenge);
    expect(req.body).not.toContain('secret');
    return json(calls === 2 ? {error: 'slow_down', interval: 12} : issued);
  }, time));
  await flow.start('Iv1.synthetic');
  expect(await flow.poll()).toBeUndefined();
  time.advance(5000);
  await Promise.all([flow.poll(), flow.poll()]);
  expect(calls).toBe(2);
  expect(flow.state).toMatchObject({nextPollAt: 17000});
  time.advance(12000);
  expect(await flow.poll()).toMatchObject({clientId: 'Iv1.synthetic', pair: {accessToken: 'ghu_first'}});
  expect(flow.state).toEqual({kind: 'authorized'});
  expect(await flow.poll()).toBeUndefined();
});

test('background aborts an in-flight poll and late success never counts', async () => {
  const time = clock();
  const enter = deferred<AbortSignal>();
  const late = deferred<Response>();
  const flow = new DeviceFlow(new GitHubTransport(async (url, req) => {
    if (url.endsWith('/code')) return json(challenge);
    enter.resolve(req.signal);
    return late.promise;
  }, time));
  await flow.start('Iv1.synthetic');
  time.advance(5000);
  const poll = flow.poll();
  const signal = await enter.promise;
  flow.setForeground(false);
  expect(signal.aborted).toBe(true);
  time.advance(60000);
  flow.setForeground(true);
  late.resolve(json(issued));
  expect(await poll).toBeUndefined();
  expect(flow.state).toEqual({kind: 'expired'});
});

test('untrusted verification URL and a non-expiring token are never adopted', async () => {
  const time = clock();
  let badUrl = true;
  const flow = new DeviceFlow(new GitHubTransport(async url => url.endsWith('/code') ? json({...challenge, verification_uri: badUrl ? 'https://github.com.invalid/login/device' : DEVICE_VERIFICATION_URL}) : json({access_token: 'ghu_only'}), time));
  await flow.start('Iv1.synthetic');
  expect(flow.state).toMatchObject({kind: 'failed'});
  badUrl = false;
  await flow.start('Iv1.synthetic');
  time.advance(5000);
  expect(await flow.poll()).toBeUndefined();
  expect(flow.state).toMatchObject({kind: 'failed'});
});
