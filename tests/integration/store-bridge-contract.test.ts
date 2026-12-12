import {expect, test} from 'bun:test';
import {createFixtureBridge, type Lease, type Scope, type StorePort} from './store-bridge-contract.fixture';

const sample = 'fixture-body';
const scope = {accountId: 11, repositoryId: 22};
const sibling = {...scope, repositoryId: 23};
const initial = {...scope, generation: 1, expiresAt: 10};
const next = {...initial, generation: 2};
const key = ({accountId, repositoryId}: Scope) => `${accountId}/${repositoryId}`;
const latch = () => {
  let release!: () => void;
  const wait = new Promise<void>(resolve => { release = resolve; });
  return {wait, release};
};

function fixture() {
  const rows = new Map([[key(sibling), sample]]);
  let time = 1;
  let current: Lease | undefined;
  let pending: Scope | undefined;
  let uncertain: Scope | undefined;
  let verified = false;
  let fault: 'begin' | 'verify' | 'clear' | undefined;
  const steps: string[] = [];
  const live = (sent: Lease) => !pending && !uncertain && !!current &&
    current.generation === sent.generation && key(current) === key(sent) && time < current.expiresAt;
  const reply = (lease: Lease, value: unknown) => ({...lease, value});
  const same = (a: Scope | undefined, b: Scope) => a !== undefined && key(a) === key(b);
  const owner: StorePort = {
    async read(lease) { return live(lease) ? reply(lease, rows.get(key(lease)) ?? null) : undefined; },
    async save(lease) {
      if (!live(lease)) return;
      rows.set(key(lease), sample);
      return reply(lease, true);
    },
    async beginPurge(target) {
      steps.push(`begin:${key(target)}`);
      current = undefined;
      if (uncertain && !same(uncertain, target)) return false;
      if (fault === 'begin') { uncertain = target; return false; }
      pending = target;
      uncertain = undefined;
      verified = false;
      return true;
    },
    async finishPurge(target) {
      steps.push('finish');
      if (!same(pending, target)) return false;
      rows.delete(key(target));
      return true;
    },
    async verifyPurge(target) {
      steps.push('verify');
      verified = same(pending, target) && !rows.has(key(target)) && fault !== 'verify';
      return verified;
    },
    async clearPurge(target) {
      steps.push('clear');
      if (!same(pending, target) || !verified || rows.has(key(target))) return false;
      pending = undefined;
      if (fault === 'clear') { uncertain = target; return false; }
      return true;
    },
  };
  const bridge = createFixtureBridge(owner, () => time);
  return {
    bridge, owner, rows, steps,
    grant(lease = initial) { if (bridge.grant(lease)) { current = lease; return true; } return false; },
    lock() { current = undefined; bridge.lock(); },
    expire() { time = initial.expiresAt; },
    fault(value: typeof fault) { fault = value; },
  };
}

test('current numeric scope and generation publish saved and read results', async () => {
  const f = fixture();
  expect(f.grant()).toBe(true);
  expect(await f.bridge.save()).toBe(true);
  expect(f.bridge.snapshot()).toEqual({kind: 'saved'});
  expect(await f.bridge.read()).toBe(true);
  expect(f.bridge.snapshot()).toEqual({kind: 'body', value: sample});
});

for (const operation of ['read', 'save'] as const) {
  test(`${operation} refuses dispatch for expired or nonnumeric grants`, async () => {
    const f = fixture();
    let calls = 0;
    f.owner[operation] = async () => { calls++; return undefined; };
    expect(f.grant({...initial, accountId: 1.5})).toBe(false);
    expect(f.grant({...initial, repositoryId: Number.MAX_SAFE_INTEGER + 1})).toBe(false);
    expect(await f.bridge[operation]()).toBe(false);
    expect(f.grant()).toBe(true);
    f.expire();
    expect(await f.bridge[operation]()).toBe(false);
    expect(calls).toBe(0);
  });

  test(`${operation} requires a matching scope, generation and result value`, async () => {
    const f = fixture();
    expect(f.grant(next)).toBe(true);
    const value = operation === 'read' ? sample : true;
    const valid = {...next, value};
    for (const wire of [
      {...valid, accountId: 12}, {...valid, repositoryId: 23},
      {...valid, repositoryId: '22'}, {...valid, generation: initial.generation},
      {...valid, value: operation === 'read' ? undefined : 1},
    ]) {
      f.owner[operation] = async () => wire;
      expect(await f.bridge[operation]()).toBe(false);
      expect(f.bridge.snapshot()).toEqual({kind: 'ready'});
    }
    f.owner[operation] = async () => valid;
    expect(await f.bridge[operation]()).toBe(true);
    expect(f.bridge.snapshot().kind).toBe(operation === 'read' ? 'body' : 'saved');
  });

  for (const event of ['lock', 'revoke', 'expire'] as const) {
    test(`${operation} acknowledgement held across ${event} cannot publish in a fresh generation`, async () => {
      const f = fixture();
      expect(f.grant()).toBe(true);
      expect(await f.bridge.save()).toBe(true);
      expect(await f.bridge.read()).toBe(true);
      expect(f.bridge.snapshot()).toEqual({kind: 'body', value: sample});
      const returned = latch();
      const waiting = latch();
      const original = f.owner[operation];
      let captured: unknown;
      f.owner[operation] = async lease => {
        const result = await original(lease);
        captured = result;
        returned.release();
        await waiting.wait;
        return result;
      };
      const old = f.bridge[operation]();
      await returned.wait;
      try {
        expect(captured).toMatchObject({...initial, value: operation === 'read' ? sample : true});
        if (event === 'lock') f.lock();
        else if (event === 'revoke') expect(await f.bridge.purge()).toBe(true);
        else f.expire();
        expect(f.bridge.snapshot()).toEqual({kind: 'closed'});
        expect(f.grant({...next, expiresAt: 20})).toBe(true);
        f.owner[operation] = original;
        expect(await f.bridge[operation]()).toBe(true);
        // Distinguishable view so an obsolete publication cannot look like a no-op.
        if (operation === 'save') expect(await f.bridge.read()).toBe(true);
        else expect(await f.bridge.save()).toBe(true);
      } finally { waiting.release(); }
      expect(await old).toBe(false);
      expect(f.bridge.snapshot().kind).toBe(operation === 'read' ? 'saved' : 'body');
    });
  }
}

test('synthetic owner refuses a held write before mutation after lock', async () => {
  const f = fixture();
  expect(f.grant()).toBe(true);
  const original = f.owner.save;
  const waiting = latch();
  const arrived = latch();
  f.owner.save = async lease => {
    arrived.release();
    await waiting.wait;
    return original(lease);
  };
  const old = f.bridge.save();
  await arrived.wait;
  f.lock();
  waiting.release();
  expect(await old).toBe(false);
  expect(f.rows.has(key(scope))).toBe(false);
  f.owner.save = original;
  expect(f.grant(next)).toBe(true);
  expect(await f.bridge.save()).toBe(true);
  expect(f.rows.get(key(scope))).toBe(sample);
});

test.each(['begin', 'verify', 'clear'] as const)('explicit same-owner retry after %s failure stays closed until fresh grant', async fault => {
  const f = fixture();
  expect(f.grant()).toBe(true);
  expect(await f.bridge.save()).toBe(true);
  expect(f.rows.get(key(scope))).toBe(sample);
  f.fault(fault);
  const started = f.bridge.purge();
  expect(f.bridge.snapshot()).toEqual({kind: 'closed'});
  expect(await started).toBe(false);
  const stages = [`begin:${key(scope)}`, 'finish', 'verify', 'clear'];
  const interrupted = stages.slice(0, fault === 'begin' ? 1 : fault === 'verify' ? 3 : 4);
  expect(f.steps).toEqual(interrupted);
  expect(f.grant({...next, ...sibling})).toBe(false);
  expect(await f.bridge.read()).toBe(false);
  expect(await f.bridge.save()).toBe(false);
  f.fault(undefined);
  const finish = f.owner.finishPurge;
  const waiting = latch();
  const arrived = latch();
  f.owner.finishPurge = async target => {
    arrived.release();
    await waiting.wait;
    return finish(target);
  };
  const retry = f.bridge.retryPurge();
  await arrived.wait;
  try {
    expect(f.grant(next)).toBe(false);
    expect(await f.bridge.retryPurge()).toBe(false);
    expect(await f.bridge.purge()).toBe(false);
    expect(f.bridge.snapshot()).toEqual({kind: 'closed'});
  } finally { waiting.release(); }
  expect(await retry).toBe(true);
  expect(f.steps).toEqual([...interrupted, ...stages]);
  expect(f.rows.has(key(scope))).toBe(false);
  expect(f.rows.get(key(sibling))).toBe(sample);
  expect(f.bridge.snapshot()).toEqual({kind: 'closed'});
  expect(f.grant()).toBe(false);
  expect(f.grant(next)).toBe(true);
  expect(await f.bridge.read()).toBe(true);
  expect(f.bridge.snapshot()).toEqual({kind: 'miss'});
  expect(await f.bridge.save()).toBe(true);
  expect(await f.bridge.read()).toBe(true);
  expect(f.bridge.snapshot()).toEqual({kind: 'body', value: sample});
});
