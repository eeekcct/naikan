import {createAndroidGitHubBackend, type AndroidGitHubModule} from '../../../src/platform/androidGitHubNetwork';

export const FIXTURE_BYTES = 10 * 1024 * 1024 - 17;
const CHUNK_SIZE = 8192;
const RELEASE_TIME_REFERENCE_MS = 15_000;
export interface FixtureModule extends Omit<AndroidGitHubModule, 'open'> {
  open(): number;
}

export async function runTransfer(native: FixtureModule, now: () => number, controller = new AbortController()) {
  let starts = 0;
  let takes = 0;
  let pending = 0;
  const backend = createAndroidGitHubBackend({
    // There is no URL, credential, or size input at the actual native entry point.
    open: () => native.open(),
    start(id, read) { starts++; native.start(id, read); },
    take(id) {
      takes++;
      const value = native.take(id);
      if (value === null) pending++;
      return value;
    },
    finish: id => native.finish(id),
    abort: id => native.abort(id),
  });
  const started = now();
  try {
    const response = await backend('synthetic:mailbox', {
      method: 'GET', headers: {}, redirect: 'manual', signal: controller.signal, maxBytes: FIXTURE_BYTES,
    });
    if (response.status !== 200 || response.headers.get('content-length') !== String(FIXTURE_BYTES) || !response.body) {
      throw new Error('invalid synthetic response');
    }
    const reader = response.body.getReader();
    let bytes = 0;
    let chunks = 0;
    for (;;) {
      const part = await reader.read();
      if (part.done) break;
      const data = part.value;
      const expectedSize = Math.min(CHUNK_SIZE, FIXTURE_BYTES - bytes);
      if (!data || expectedSize <= 0 || data.length !== expectedSize) throw new Error('invalid chunk size');
      // The first two bytes of every chunk (including the tail) encode its absolute ordinal.
      if ((data[0] | (data[1] << 8)) !== chunks) throw new Error('synthetic byte mismatch');
      for (let i = 2; i < data.length; i++) {
        const index = bytes + i;
        if (data[i] !== ((index ^ (index >>> 8) ^ (index >>> 16)) & 255)) throw new Error('synthetic byte mismatch');
      }
      bytes += data.length;
      chunks++;
    }
    if (bytes !== FIXTURE_BYTES || starts !== chunks + 2 || takes - pending !== starts) throw new Error('incomplete transfer');
    const elapsedMs = now() - started;
    if (!Number.isFinite(elapsedMs) || elapsedMs <= 0) throw new Error('invalid elapsed time');
    return {bytes, chunks, starts, takes, pending, elapsedMs, withinReleaseTimeReference: elapsedMs < RELEASE_TIME_REFERENCE_MS};
  } finally {
    // EOF already released the native slot; failure must abandon any active exchange.
    controller.abort();
  }
}

/** A foreground exit invalidates the whole sample, even if the app is active again at EOF. */
export async function runForegroundTransfer(native: FixtureModule, now: () => number, foreground: {
  isActive(): boolean;
  subscribeToExit(listener: () => void): () => void;
}) {
  const controller = new AbortController();
  const interrupted = {status: 'interrupted'} as const;
  let exited = false;
  const unsubscribe = foreground.subscribeToExit(() => {
    exited = true;
    controller.abort();
  });
  try {
    if (exited || !foreground.isActive()) return interrupted;
    const sample = await runTransfer(native, now, controller);
    return exited || !foreground.isActive() ? interrupted : {status: 'complete' as const, sample};
  } catch (error) {
    if (exited || !foreground.isActive()) return interrupted;
    throw error;
  } finally {
    unsubscribe();
  }
}
