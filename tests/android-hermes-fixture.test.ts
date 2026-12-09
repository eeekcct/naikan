import {expect, test} from 'bun:test';
import {runForegroundTransfer, runTransfer} from '../scripts/android-hermes-fixture/project/transfer';

const bytes = 10 * 1024 * 1024 - 17;
const chunkSize = 8192;
const chunks = Math.ceil(bytes / chunkSize);

function bridge(corruptOffset?: number, sourceChunk = (ordinal: number) => ordinal) {
  let offset = 0;
  let read = false;
  let pending = true;
  let acknowledged = true;
  let aborted = false;
  const hex = Array.from({length: 256}, (_, n) => n.toString(16).padStart(2, '0'));
  return {
    open: () => 1,
    start(_id: number, next: boolean) {
      expect(acknowledged).toBe(true);
      acknowledged = false;
      read = next;
    },
    take() {
      if (pending) { pending = false; return null; }
      if (!read) return {value: {status: 200, headers: {'content-length': `~${bytes}`}, hasBody: true}};
      if (offset === bytes) return {value: null};
      let wire = '';
      const end = Math.min(offset + chunkSize, bytes);
      const ordinal = sourceChunk(offset / chunkSize);
      const start = ordinal * chunkSize;
      for (let i = 0; offset < end; offset++, i++) {
        const index = start + i;
        const byte = i === 0 ? ordinal % 256 : i === 1 ? Math.floor(ordinal / 256) : (index ^ (index >>> 8) ^ (index >>> 16)) & 255;
        wire += hex[byte ^ Number(offset === corruptOffset)];
      }
      return {value: wire};
    },
    finish() { acknowledged = true; },
    abort() { aborted = true; },
    wasAborted: () => aborted,
  };
}

test('counts complete near-limit delivery through the shipping polling and hex reader', async () => {
  const native = bridge();
  let clock = 0;
  expect(await runForegroundTransfer(native, () => ++clock, {
    isActive: () => true, subscribeToExit: () => () => {},
  })).toMatchObject({
    status: 'complete', sample: {
      bytes, chunks, starts: chunks + 2, takes: chunks + 3, pending: 1, elapsedMs: expect.any(Number),
      withinReleaseTimeReference: true,
    },
  });
  expect(native.wasAborted()).toBe(false);
});

test('rejects a wrong decoded byte and aborts the mailbox', async () => {
  const native = bridge(8194);
  await expect(runTransfer(native, performance.now.bind(performance))).rejects.toThrow('byte mismatch');
  expect(native.wasAborted()).toBe(true);
});

// Full chunks 1 and 256 collided byte-for-byte before the ordinal was encoded.
test.each([
  ['swapped full chunks', (n: number) => n === 1 ? 256 : n === 256 ? 1 : n],
  ['duplicated chunk replacing a dropped chunk', (n: number) => n === 256 ? 1 : n],
  ['wrong ordinal on the tail', (n: number) => n === chunks - 1 ? n - 1 : n],
] as const)('rejects %s despite unchanged sizes and count', async (_, sourceChunk) => {
  const native = bridge(undefined, sourceChunk);
  await expect(runTransfer(native, performance.now.bind(performance))).rejects.toThrow('synthetic byte mismatch');
  expect(native.wasAborted()).toBe(true);
});

test('leaving foreground aborts a pending body pull and returning cannot salvage the run', async () => {
  let onExit = () => {};
  let active = true;
  let subscribed = false;
  let reads = 0;
  let abortedOnExit = false;
  const foreground = {
    isActive: () => active,
    subscribeToExit(listener: () => void) {
      subscribed = true;
      onExit = listener;
      return () => { subscribed = false; };
    },
  };
  const native = bridge();
  const take = native.take;
  const start = native.start;
  const run = runForegroundTransfer({...native,
    start(id, read) { start(id, read); if (read) reads++; },
    take() {
      if (!reads) return take();
      active = false;
      onExit();
      active = true;
      abortedOnExit = native.wasAborted();
      return null;
    },
  }, () => 1, foreground);
  expect(await run).toEqual({status: 'interrupted'});
  expect(abortedOnExit).toBe(true);
  expect(reads).toBe(1);
  expect(subscribed).toBe(false);
});

test('refuses to open the mailbox while not in foreground', async () => {
  const native = {...bridge(), open() { throw new Error('unexpected open'); }};
  expect(await runForegroundTransfer(native, () => 1, {
    isActive: () => false, subscribeToExit: () => () => {},
  })).toEqual({status: 'interrupted'});
});

test('an exit after EOF but before publishing discards the complete result', async () => {
  let onExit = () => {};
  let clock = 0;
  const outcome = await runForegroundTransfer(bridge(), () => {
    if (++clock === 2) onExit();
    return clock;
  }, {
    isActive: () => true,
    subscribeToExit(listener) { onExit = listener; return () => {}; },
  });
  expect(clock).toBe(2);
  expect(outcome).toEqual({status: 'interrupted'});
});

test('reports complete transfer above the shipping time reference separately', async () => {
  let clock = 0;
  const result = await runTransfer(bridge(), () => { const ms = clock; clock += 15_001; return ms; });
  expect(result.withinReleaseTimeReference).toBe(false);
});
