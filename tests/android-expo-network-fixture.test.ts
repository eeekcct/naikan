import {expect, test} from 'bun:test';
import {mkdtempSync, readFileSync, readdirSync, rmSync} from 'node:fs';
import {join} from 'node:path';
import {admitSingleTabletStartup, judgement, runNoNetwork, runOfflineControl, runScenario, runSingleTablet, scenarios, storageAttributionIsClean, verifyBytes,
  type FixtureModule} from '../scripts/android-expo-network-fixture/project/run';

function observation(fileEvents: number, afterFileBytes: number) {
  return {samples: 2, watchedDirs: 7, fileEvents, baselineFiles: 1,
    sampledMaxFiles: afterFileBytes > 65 ? 2 : 1, afterFiles: afterFileBytes > 65 ? 2 : 1,
    baselineFileBytes: 65, sampledMaxFileBytes: afterFileBytes, afterFileBytes,
    sourceBytes: 0, readCalls: 0, readFailures: 0, connectionsAcquired: 0, connectionsReleased: 0};
}

test('cold-start control reports the dirty evidence without opening a transport', async () => {
  let ended = false;
  let closed = false;
  const native = {
    open() { throw new Error('unexpected transport'); },
    startupReady: () => true,
    endStartup() { ended = true; },
    startupResult: () => ended ? observation(1, 844353) : null,
    stopStartup() { closed = true; },
  } as unknown as FixtureModule;
  const result = await runNoNetwork(native, new AbortController().signal);
  expect(result).toMatchObject({phase: 'startup-no-network', noTransport: true, fileEvents: 1, afterFileBytes: 844353, storageClean: false});
  expect(closed).toBe(true);
});

test('offline idle uses the positive controls but no exchange, and event-only evidence stays dirty', async () => {
  const calls: string[] = [];
  const native = {
    prepare: (id: string) => calls.push(id),
    ready: () => true,
    open() { throw new Error('unexpected transport'); },
    end: () => calls.push('end'),
    result: () => observation(1, 65),
    stopMeasurement: () => calls.push('stop'),
  } as unknown as FixtureModule;
  const result = await runOfflineControl(native, new AbortController().signal);
  expect(calls).toEqual(['offline-control', 'end', 'stop']);
  expect(result).toMatchObject({phase: 'offline-idle', noTransport: true, storageClean: false});
});

test('first receive holds its observer for the same minimum post-ready window as offline idle', async () => {
  let readyAt = 0;
  let endedAt = 0;
  const native = {
    prepare() {},
    ready() { readyAt = performance.now(); return true; },
    open() { throw new Error('synthetic no-response control'); },
    settled: () => true,
    end() { endedAt = performance.now(); },
    result: () => observation(1, 65),
    stopMeasurement() {},
  } as unknown as FixtureModule;
  const result = await runScenario(native, scenarios[0], new AbortController().signal);
  expect(result).toMatchObject({id: 'below', passed: false, fileEvents: 1});
  expect(endedAt - readyAt).toBeGreaterThanOrEqual(1000);
});

test('single tablet refuses dirty or missing startup evidence before dispatch', () => {
  const clean = {...observation(0, 65), noTransport: true, storageClean: true, attributionClean: true,
    interrupted: false, observationMissing: false, knownDirty: false};
  expect(admitSingleTabletStartup(clean)).toBe('ready');
  expect(admitSingleTabletStartup({...clean, ...observation(1, 844353)})).toBe('startup-storage-failed');
  expect(admitSingleTabletStartup({...clean, ...observation(1, 65)})).toBe('startup-storage-failed');
  expect(admitSingleTabletStartup({...clean, attributionClean: false})).toBe('startup-storage-failed');
  expect(admitSingleTabletStartup({...clean, observationMissing: true})).toBe('invalid-startup');
  expect(admitSingleTabletStartup({...clean, noTransport: false})).toBe('invalid-startup');
});

test('single-tablet cases after below still hold the post-ready storage window', async () => {
  let readyAt = 0;
  let endedAt = 0;
  const native = {
    prepare() {},
    ready() { readyAt = performance.now(); return true; },
    open() { throw new Error('synthetic no-response control'); },
    settled: () => true,
    end() { endedAt = performance.now(); },
    result: () => observation(1, 65),
    stopMeasurement() {},
  } as unknown as FixtureModule;
  const result = await runScenario(native, scenarios[1], new AbortController().signal);
  expect(result).toMatchObject({id: 'exact', passed: false, fileEvents: 1});
  expect(endedAt - readyAt).toBeGreaterThanOrEqual(1000);
});

test('offsetting category changes cannot hide behind unchanged aggregate values', () => {
  const buckets = Object.fromEntries(['internalCache', 'internalCode', 'internalOther', 'externalCache', 'externalFiles'].flatMap(
    area => ['Events', 'PeakFilesDelta', 'FinalFilesDelta', 'PeakBytesDelta', 'FinalBytesDelta'].map(field => [area + field, 0])));
  expect(storageAttributionIsClean(buckets)).toBe(true);
  expect(storageAttributionIsClean({})).toBe(false);
  expect(storageAttributionIsClean({...buckets, internalCacheFinalBytesDelta: -32, internalCodeFinalBytesDelta: 32})).toBe(false);
});

test('startup interruption preserves delivered non-control events and never opens', async () => {
  const controller = new AbortController();
  let opened = 0;
  const native = {
    startupReady() { controller.abort(); return false; },
    stopStartup: () => ({observationComplete: 0, knownStorageDirty: 1, externalCacheEvents: 2, fileEvents: 2}),
    open() { opened++; },
  } as unknown as FixtureModule;
  const result = await runNoNetwork(native, controller.signal);
  expect(opened).toBe(0);
  expect(result).toMatchObject({observationMissing: true, interrupted: true, knownDirty: true, externalCacheEvents: 2});
  expect(admitSingleTabletStartup(result)).toBe('startup-storage-failed');
});

test('case denial before open preserves dirt plus missing evidence', async () => {
  let opened = 0;
  const native = {
    prepare() {},
    ready() { throw new Error('synthetic observation failure'); },
    stopMeasurement: () => ({observationComplete: 0, knownStorageDirty: 1, fileEvents: 1,
      externalFilesEvents: 1, dispatchDenials: 56, dispatched: 0}),
    open() { opened++; },
  } as unknown as FixtureModule;
  const result = await runScenario(native, scenarios[1], new AbortController().signal);
  expect(opened).toBe(0);
  expect(result).toMatchObject({observationMissing: true, interrupted: false, knownDirty: true,
    externalFilesEvents: 1, dispatched: 0, passed: false});
});

const healthyWindow = {
  ...observation(0, 65), observationComplete: 1, knownStorageDirty: 0,
  dispatchDenials: 0, watchExpected: 7, watchStartAcks: 7, watchEndAcks: 7,
  ...Object.fromEntries(['internalCache', 'internalCode', 'internalOther', 'externalCache', 'externalFiles'].flatMap(
    area => ['Events', 'PeakFilesDelta', 'FinalFilesDelta', 'PeakBytesDelta', 'FinalBytesDelta',
      'BaselineFiles', 'AfterFiles', 'BaselineBytes', 'AfterBytes'].map(field =>
      [area + field, area === 'internalCache' && /^(Baseline|After)Files$/.test(field) ? 1 :
        area === 'internalCache' && /^(Baseline|After)Bytes$/.test(field) ? 65 : 0]))),
  ...Object.fromEntries(['PssKiB', 'RssKiB', 'JavaBytes', 'NativeBytes'].flatMap(metric =>
    ['baseline', 'sampledMax', 'after'].map(prefix => [prefix + metric, 123]))),
};

test('session dispatches a clean staged control and stops before the next dispatch on seam denial', async () => {
  const control = scenarios.find(row => row.id === 'declared')!;
  const plan = [control, scenarios[0], scenarios[1]];
  const started: string[] = [];
  const prepared: string[] = [];
  const native = {
    startupReady: () => true,
    endStartup() {},
    startupResult: () => healthyWindow,
    stopStartup: () => healthyWindow,
    prepare(id: string) { prepared.push(id); },
    ready() { if (prepared.length !== 1) throw new Error('synthetic seam denial'); return true; },
    open: () => 1,
    start(_id: number, read: boolean) { expect(read).toBe(false); started.push(prepared.at(-1)!); },
    take: () => ({code: 'ERR_NAIKAN_LIMIT'}),
    finish() {}, abort() {},
    readPending: () => false,
    mark() {},
    settled: () => true,
    end() {},
    result: () => ({...healthyWindow, dispatched: 1, connectionsAcquired: 1, connectionsReleased: 1}),
    stopMeasurement: () => ({dispatchDenials: 50, knownStorageDirty: 1, observationComplete: 0, dispatched: 0}),
  } satisfies FixtureModule;
  const result = await runSingleTablet(native, new AbortController().signal, plan);
  expect(result.status).toBe('ready');
  expect(started).toEqual(['declared']);
  expect(prepared).toEqual(['declared', 'below']);
  expect(result.cases).toMatchObject([
    {id: 'declared', passed: true, dispatched: 1},
    {id: 'below', passed: false, dispatched: 0, knownDirty: true, observationMissing: true},
  ]);
  expect(result.passed).toBe(false);
  console.log('synthetic session: declared dispatch=1; below dispatch=0; exact not prepared');
});

test('requires native sentinel and understands withheld overflow chunks', () => {
  const scenario = scenarios.find(row => row.id === 'overflow')!;
  const evidence = {outcome: 'limit', delivered: 65530, largestChunk: 8192, published: 0, peakValid: true, storageClean: true,
    native: {sourceBytes: 65537, readCalls: 10, readFailures: 0, connectionsAcquired: 1, connectionsReleased: 1}};
  expect(judgement(scenario, evidence)).toBe(true);
  expect(judgement(scenario, {...evidence, delivered: 65537})).toBe(false);
  expect(judgement(scenario, {...evidence, native: {...evidence.native, sourceBytes: 65536}})).toBe(false);
  expect(judgement(scenario, {...evidence, storageClean: false})).toBe(false);
});

test('requires zero published payload and a failed, released pending read on cancellation', () => {
  const scenario = scenarios.find(row => row.id === 'cancel')!;
  const evidence = {outcome: 'cancelled', delivered: 512, largestChunk: 512, published: 0, peakValid: true, storageClean: true,
    native: {sourceBytes: 512, readCalls: 2, readFailures: 1, connectionsAcquired: 1, connectionsReleased: 1}};
  expect(judgement(scenario, evidence)).toBe(true);
  expect(judgement(scenario, {...evidence, published: 512})).toBe(false);
  expect(judgement(scenario, {...evidence, outcome: 'success'})).toBe(false);
  expect(judgement(scenario, {...evidence, native: {...evidence.native, readFailures: 0}})).toBe(false);
  expect(judgement(scenario, {...evidence, native: {...evidence.native, connectionsReleased: 0}})).toBe(false);
});

test('checks ordinal bytes across the payload and rejects swapped blocks', () => {
  const bytes = new Uint8Array(512);
  bytes.fill(0xff, 4, 256);
  bytes[256] = 1;
  bytes.fill(0xfe, 260);
  expect(verifyBytes(bytes, 512)).toBe(true);
  expect(verifyBytes(bytes, 511)).toBe(false);
  expect(verifyBytes(new Uint8Array([...bytes.slice(256), ...bytes.slice(0, 256)]), 512)).toBe(false);
});

test('stages only a dedicated Expo loopback project with an inert shipping adapter', () => {
  const parent = mkdtempSync(join(process.cwd(), '.net-stage-test-'));
  try {
    const stage = join(parent, 'app');
    const result = Bun.spawnSync([process.execPath, 'scripts/android-expo-network-fixture/stage.mjs', stage]);
    expect(result.exitCode).toBe(0);
    expect(readdirSync(stage).sort()).toEqual(['app.json', 'bun.lock', 'entry.tsx', 'modules', 'package.json', 'run.ts', 'scenarios.json', 'src', 'tsconfig.json']);
    expect(readdirSync(join(stage, 'modules'))).toEqual(['expo-network-fixture']);
    expect(readdirSync(join(stage, 'src/platform')).sort()).toEqual(['androidGitHubNetwork.ts', 'githubFetchAdapter.ts']);
    const native = 'android/src/main/java/expo/modules/naikannetwork/';
    const packaged = join(stage, 'modules/expo-network-fixture', native);
    const source = join('modules/naikan-github-network', native);
    expect(readFileSync(join(packaged, 'BridgeExchanges.kt'), 'utf8')).toBe(readFileSync(join(source, 'BridgeExchanges.kt'), 'utf8'));
    expect(readFileSync(join(packaged, 'WindowAdmission.kt'), 'utf8')).toBe(
      readFileSync(join('scripts/android-expo-network-fixture/project', native, 'WindowAdmission.kt'), 'utf8'));
    expect(readFileSync(join(stage, 'src/platform/androidGitHubNetwork.ts'), 'utf8')).toBe(readFileSync('src/platform/androidGitHubNetwork.ts', 'utf8'));
    expect(readFileSync(join(source, 'NaikanGitHubNetworkModule.kt'), 'utf8')).toContain('RELEASE_NETWORK_VERIFIED = false');
    const config = JSON.parse(readFileSync(join(stage, 'app.json'), 'utf8')).expo;
    expect(config.android).toMatchObject({package: 'org.naikan.exponetworksingle', allowBackup: false});
    expect(config.name).toBe('Naikan NET-01 Single Tablet');
    expect(config.updates.enabled).toBe(false);
    const manifestPackage = JSON.parse(readFileSync('app.json', 'utf8')).expo.android.package;
    expect(config.android.package).not.toBe(manifestPackage);
    expect(config.android.package).not.toBe('org.naikan.exponetworkfixture');
    expect(config.android.package).not.toBe('org.naikan.exponetworkdiagnostic');
    expect(readFileSync(join(packaged, 'ExpoNetworkFixtureModule.kt'), 'utf8')).toContain('http://127.0.0.1:18765/');
    expect(readFileSync(join(packaged, 'StartupStorageProvider.kt'), 'utf8')).toContain('class StartupStorageProvider : ContentProvider()');
    const manifest = readFileSync(join(stage, 'modules/expo-network-fixture/android/src/main/AndroidManifest.xml'), 'utf8');
    expect(manifest).toMatch(/<provider[^>]+StartupStorageProvider[^>]+android:exported="false"[^>]*\/>/);
    expect(Bun.spawnSync([process.execPath, 'scripts/android-expo-network-fixture/stage.mjs', stage]).exitCode).not.toBe(0);
  } finally { rmSync(parent, {recursive: true, force: true}); }
});
