import {expect, test} from 'bun:test';
import {mkdtempSync, readFileSync, readdirSync, rmSync} from 'node:fs';
import {join} from 'node:path';
import {judgement, runNoNetwork, runOfflineControl, runScenario, scenarios, storageAttributionIsClean, verifyBytes,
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

test('offsetting category changes cannot hide behind unchanged aggregate values', () => {
  const buckets = Object.fromEntries(['internalCache', 'internalCode', 'internalOther', 'externalCache', 'externalFiles'].flatMap(
    area => ['Events', 'PeakFilesDelta', 'FinalFilesDelta', 'PeakBytesDelta', 'FinalBytesDelta'].map(field => [area + field, 0])));
  expect(storageAttributionIsClean(buckets)).toBe(true);
  expect(storageAttributionIsClean({})).toBe(false);
  expect(storageAttributionIsClean({...buckets, internalCacheFinalBytesDelta: -32, internalCodeFinalBytesDelta: 32})).toBe(false);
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
    expect(readFileSync(join(stage, 'src/platform/androidGitHubNetwork.ts'), 'utf8')).toBe(readFileSync('src/platform/androidGitHubNetwork.ts', 'utf8'));
    expect(readFileSync(join(source, 'NaikanGitHubNetworkModule.kt'), 'utf8')).toContain('RELEASE_NETWORK_VERIFIED = false');
    const config = JSON.parse(readFileSync(join(stage, 'app.json'), 'utf8')).expo;
    expect(config.android).toMatchObject({package: 'org.naikan.exponetworkdiagnostic', allowBackup: false});
    expect(config.name).toBe('Naikan NET-01 Diagnostic');
    expect(config.updates.enabled).toBe(false);
    const manifestPackage = JSON.parse(readFileSync('app.json', 'utf8')).expo.android.package;
    expect(config.android.package).not.toBe(manifestPackage);
    expect(config.android.package).not.toBe('org.naikan.exponetworkfixture');
    expect(readFileSync(join(packaged, 'ExpoNetworkFixtureModule.kt'), 'utf8')).toContain('http://127.0.0.1:18765/');
    expect(readFileSync(join(packaged, 'StartupStorageProvider.kt'), 'utf8')).toContain('class StartupStorageProvider : ContentProvider()');
    const manifest = readFileSync(join(stage, 'modules/expo-network-fixture/android/src/main/AndroidManifest.xml'), 'utf8');
    expect(manifest).toMatch(/<provider[^>]+StartupStorageProvider[^>]+android:exported="false"[^>]*\/>/);
    expect(Bun.spawnSync([process.execPath, 'scripts/android-expo-network-fixture/stage.mjs', stage]).exitCode).not.toBe(0);
  } finally { rmSync(parent, {recursive: true, force: true}); }
});
