import {GITHUB_RAW, GitHubError, GitHubTransport} from '@/core/githubTransport';
import {createAndroidGitHubBackend, type AndroidGitHubModule} from '@/platform/androidGitHubNetwork';
import {createGitHubFetch} from '@/platform/githubFetchAdapter';
import rows from './scenarios.json';

export type Scenario = {id: string; cap: number; size: number; framing: string; outcome: string};
export const scenarios: readonly Scenario[] = rows;
const cancelPrefix = 512;
const comparisonWindowMs = 1000;
const storageAreas = ['internalCache', 'internalCode', 'internalOther', 'externalCache', 'externalFiles'] as const;
const deltaFields = ['Events', 'PeakFilesDelta', 'FinalFilesDelta', 'PeakBytesDelta', 'FinalBytesDelta'] as const;
const gitPath = '/repos/synthetic/fixture/git/blobs/' + '0'.repeat(40);
const delay = () => new Promise<void>(resolve => setTimeout(resolve, 10));

export interface FixtureModule extends AndroidGitHubModule {
  startupReady(): boolean;
  endStartup(): void;
  startupResult(): Record<string, number> | null;
  stopStartup(): Record<string, number> | null;
  prepare(id: string): void;
  ready(): boolean;
  readPending(): boolean;
  settled(): boolean;
  mark(): void;
  end(): void;
  result(): Record<string, number> | null;
  stopMeasurement(): Record<string, number> | null;
}
type Evidence = {outcome: string; delivered: number; largestChunk: number; published: number; peakValid: boolean; storageClean: boolean;
  native: {sourceBytes: number; readCalls: number; readFailures: number; connectionsAcquired: number; connectionsReleased: number}};

export function verifyBytes(bytes: Uint8Array, size: number, offset = 0) {
  if (bytes.length !== size) return false;
  for (let i = 0; i < size; i++) {
    const position = i + offset;
    const block = position >>> 8;
    const column = position & 255;
    const expected = column < 4 ? (block >>> (8 * column)) & 255 : (block ^ 255) & 255;
    if (bytes[i] !== expected) return false;
  }
  return true;
}
export function judgement(row: Scenario, evidence: Evidence): boolean {
  const {native: n, delivered, largestChunk} = evidence;
  if (evidence.outcome !== row.outcome || evidence.published !== (row.outcome === 'success' ? row.size : 0) ||
    !evidence.peakValid || !evidence.storageClean ||
    n.connectionsAcquired !== 1 || n.connectionsReleased !== 1 ||
    !Number.isInteger(delivered) || !Number.isInteger(largestChunk) || largestChunk < 0 || largestChunk > 8192) return false;
  switch (row.framing) {
    case 'stall': return delivered === cancelPrefix && n.sourceBytes === cancelPrefix && n.readCalls >= 2 && n.readFailures === 1;
    case 'length':
      if (row.outcome === 'limit') return delivered === 0 && largestChunk === 0 && n.sourceBytes === 0 && n.readCalls === 0 && n.readFailures === 0;
      return delivered === row.size && n.sourceBytes === row.size && n.readCalls > 1 && n.readFailures === 0;
    case 'close':
      if (row.outcome === 'limit') return delivered >= row.cap - 8191 && delivered <= row.cap && n.sourceBytes === row.cap + 1 && n.readCalls > 1 && n.readFailures === 0;
      return delivered === row.size && n.sourceBytes === row.size && n.readCalls > 1 && n.readFailures === 0;
    default: return false;
  }
}
async function until<T>(read: () => T | null | false, signal: AbortSignal): Promise<T> {
  const deadline = performance.now() + 3000;
  while (!signal.aborted && performance.now() < deadline) {
    const result = read();
    if (result !== null && result !== false) return result;
    await delay();
  }
  throw new Error('fixture-observation');
}

function storageIsClean(summary: Record<string, number>) {
  return summary.fileEvents === 0 && ['Files', 'FileBytes'].every(metric =>
    Number.isSafeInteger(summary[`baseline${metric}`]) && summary[`baseline${metric}`] >= 0 &&
    summary[`baseline${metric}`] === summary[`sampledMax${metric}`] && summary[`baseline${metric}`] === summary[`after${metric}`]);
}
export function storageAttributionIsClean(summary: Record<string, number>) {
  return storageAreas.every(area => deltaFields.every(field => summary[area + field] === 0));
}
function noTransport(summary: Record<string, number>) {
  return ['sourceBytes', 'readCalls', 'readFailures', 'connectionsAcquired', 'connectionsReleased'].every(key => summary[key] === 0);
}

function storageObservation(summary: Record<string, number>, interrupted: boolean, incomplete = false) {
  const count = summary.watchExpected;
  const totals = [['BaselineFiles', 'baselineFiles'], ['BaselineBytes', 'baselineFileBytes'], ['AfterFiles', 'afterFiles'],
    ['AfterBytes', 'afterFileBytes'], ['Events', 'fileEvents']] as const;
  const nonnegative = (n: number) => Number.isSafeInteger(n) && n >= 0;
  const observationMissing = incomplete || summary.observationComplete !== 1 ||
    ![0, 1].includes(summary.knownStorageDirty) || ![0, 16].includes(summary.dispatchDenials) ||
    !Number.isSafeInteger(count) || count < 1 ||
    summary.watchedDirs !== count || summary.watchStartAcks !== count || summary.watchEndAcks !== count ||
    !Number.isSafeInteger(summary.samples) || summary.samples < 2 ||
    !nonnegative(summary.sampledMaxFiles) || !nonnegative(summary.sampledMaxFileBytes) ||
    !totals.every(([field, total]) => nonnegative(summary[total]) && storageAreas.every(area => nonnegative(summary[area + field])) &&
      storageAreas.reduce((sum, area) => sum + summary[area + field], 0) === summary[total]) ||
    !storageAreas.every(area => deltaFields.every(field => Number.isSafeInteger(summary[area + field])));
  const aggregateDiff = ['Files', 'FileBytes'].some(metric => {
    const before = summary[`baseline${metric}`];
    return nonnegative(before) && ['sampledMax', 'after'].some(prefix => {
      const value = summary[`${prefix}${metric}`];
      return nonnegative(value) && before !== value;
    });
  });
  const knownDirty = summary.knownStorageDirty === 1 || (nonnegative(summary.fileEvents) && summary.fileEvents > 0) || aggregateDiff ||
    storageAreas.some(area => deltaFields.some(field => Number.isSafeInteger(summary[area + field]) && summary[area + field] !== 0));
  return {interrupted, observationMissing, knownDirty: knownDirty ? true : observationMissing ? null : false};
}

function stopSafely(stop: () => Record<string, number> | null) {
  try { return stop() ?? {}; } catch { return {}; }
}

export function admitSingleTabletStartup(summary: Record<string, unknown>) {
  if (summary.knownDirty === true || (typeof summary.fileEvents === 'number' && summary.fileEvents > 0)) return 'startup-storage-failed';
  if (summary.observationMissing !== false || summary.interrupted !== false || summary.noTransport !== true) return 'invalid-startup';
  if (summary.storageClean !== true || summary.attributionClean !== true || summary.fileEvents !== 0) return 'startup-storage-failed';
  return 'ready';
}

export async function runNoNetwork(native: FixtureModule, lifecycle: AbortSignal) {
  let summary: Record<string, number> | null = null;
  try {
    await until(() => native.startupReady(), lifecycle);
    if (lifecycle.aborted) throw new Error('fixture-interrupted');
    native.endStartup();
    summary = await until(() => native.startupResult(), lifecycle);
  } catch { /* Recover the delivered evidence atomically when stopping below. */ }
  const result = stopSafely(() => native.stopStartup());
  const own = summary ?? result;
  return {...own, ...storageObservation(own, lifecycle.aborted, summary === null), phase: 'startup-no-network',
    noTransport: noTransport(own), storageClean: storageIsClean(own), attributionClean: storageAttributionIsClean(own)};
}

export async function runOfflineControl(native: FixtureModule, lifecycle: AbortSignal) {
  try {
    if (lifecycle.aborted) throw new Error('fixture-interrupted');
    native.prepare('offline-control');
    await until(() => native.ready(), lifecycle);
    const finishAt = performance.now() + comparisonWindowMs;
    await until(() => performance.now() >= finishAt, lifecycle);
    if (lifecycle.aborted) throw new Error('fixture-interrupted');
    native.end();
    const summary = await until(() => native.result(), lifecycle);
    return {...summary, phase: 'offline-idle', noTransport: noTransport(summary), storageClean: storageIsClean(summary),
      attributionClean: storageAttributionIsClean(summary)};
  } finally { stopSafely(() => native.stopMeasurement()); }
}

export async function runScenario(native: FixtureModule, row: Scenario, lifecycle: AbortSignal) {
  let delivered = 0;
  let largestChunk = 0;
  let checkedPattern = true;
  const cancel = new AbortController();
  const stop = () => cancel.abort();
  lifecycle.addEventListener('abort', stop, {once: true});
  const backend = createAndroidGitHubBackend({
    open: (...args) => native.open(...args), start: (...args) => native.start(...args), finish: id => native.finish(id), abort: id => native.abort(id),
    take: id => {
      const result = native.take(id);
      if (result === null && row.framing === 'stall' && delivered === cancelPrefix && native.readPending()) {
        native.mark();
        cancel.abort();
      }
      return result;
    },
  });
  // Use the shipping JS wrapper, policy and transport, but only in the staged root. No live backend is enabled.
  const fetch = createGitHubFetch({kind: 'verified', async fetch(url, request) {
    const response = await backend(url, request);
    const body = response.body;
    return {...response, body: body && {getReader() {
      const reader = body.getReader();
      return {...reader, async read() {
        const part = await reader.read();
        if (part.value) {
          // Verify every prefix, including aborted responses, without retaining an extra copy.
          if (row.outcome !== 'success') checkedPattern &&= verifyBytes(part.value, part.value.length, delivered);
          largestChunk = Math.max(largestChunk, part.value.length);
          delivered += part.value.length;
        }
        return part;
      }};
    }}};
  }});
  const transport = new GitHubTransport(fetch, {now: () => performance.now(), wallNow: () => Date.now(),
    after: (ms, callback) => { const timer = setTimeout(callback, ms); return () => clearTimeout(timer); }});
  let outcome = 'fixture-error';
  let published = 0;
  let summary: Record<string, number> | null = null;
  let partial: Record<string, number> = {};
  try {
    if (lifecycle.aborted) throw new Error();
    native.prepare(row.id);
    await until(() => native.ready(), lifecycle);
    if (lifecycle.aborted) throw new Error('fixture-interrupted');
    const comparisonEnd = performance.now() + comparisonWindowMs;
    try {
      // Format-only input to the shipping JS validator; native discards all headers.
      const result = await transport.get(gitPath, ['ghu', 'synthetic'].join('_'), {
        accept: GITHUB_RAW, maxBytes: row.cap, retry: false, signal: cancel.signal,
      });
      published = result.bytes.length;
      native.mark(); // Capture while the assembled JS payload is live, without extending the request deadline.
      outcome = result.status === 200 && verifyBytes(result.bytes, row.size) ? 'success' : 'unexpected-payload';
    } catch (error) { outcome = error instanceof GitHubError ? error.code : 'fixture-error'; }
    await until(() => native.settled(), lifecycle);
    // Keep every short case under observation for at least the original below floor.
    // The transport has already settled: this does not extend its deadline.
    await until(() => performance.now() >= comparisonEnd, lifecycle);
    if (lifecycle.aborted) throw new Error('fixture-interrupted');
    native.end();
    summary = await until(() => native.result(), lifecycle);
  } catch { /* The stop snapshot can still contain known violations. */ }
  finally {
    cancel.abort();
    lifecycle.removeEventListener('abort', stop);
    partial = stopSafely(() => native.stopMeasurement());
  }
  const own = summary ?? partial;
  const observation = storageObservation(own, lifecycle.aborted, summary === null);
  const peakValid = !observation.observationMissing &&
    ['PssKiB', 'RssKiB', 'JavaBytes', 'NativeBytes'].every(metric => [own[`baseline${metric}`], own[`sampledMax${metric}`], own[`after${metric}`]]
      .every(x => Number.isSafeInteger(x) && x > 0) && own[`sampledMax${metric}`] >= Math.max(own[`baseline${metric}`], own[`after${metric}`]));
  const storageClean = storageIsClean(own);
  const evidence = {outcome, delivered, largestChunk, published, peakValid, storageClean, native: {
    sourceBytes: own.sourceBytes, readCalls: own.readCalls, readFailures: own.readFailures,
    connectionsAcquired: own.connectionsAcquired, connectionsReleased: own.connectionsReleased,
  }};
  const attributionClean = storageAttributionIsClean(own);
  return {id: row.id, ...own, ...observation, outcome: lifecycle.aborted ? 'interrupted' : outcome,
    delivered, largestChunk, published, peakValid, storageClean, attributionClean,
    passed: !observation.interrupted && observation.knownDirty === false && own.dispatched === 1 &&
      checkedPattern && judgement(row, evidence) && attributionClean};
}

export async function runSingleTablet(native: FixtureModule, lifecycle: AbortSignal, plan = scenarios) {
  const startup = await runNoNetwork(native, lifecycle);
  const status = admitSingleTabletStartup(startup);
  const cases = [];
  if (status === 'ready') for (const row of plan) {
    if (lifecycle.aborted) break;
    const result = await runScenario(native, row, lifecycle);
    cases.push(result);
    if (!result.passed) break;
  }
  return {startup, status, passed: status === 'ready' && !lifecycle.aborted && plan.length > 0 &&
    cases.length === plan.length && cases.every(row => row.passed), cases};
}
