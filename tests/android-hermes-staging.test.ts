import {expect, test} from 'bun:test';
import {copyFileSync, existsSync, mkdirSync, mkdtempSync, readdirSync, renameSync, rmSync, symlinkSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {dirname, join} from 'node:path';

const fixture = 'scripts/android-hermes-fixture';
const project = `${fixture}/project`;
const moduleDir = 'modules/naikan-hermes-fixture';
const kt = 'android/src/main/java/expo/modules/naikannetwork';
const nativeFiles = [
  'package.json', 'expo-module.config.json', 'android/build.gradle', 'android/src/main/AndroidManifest.xml',
  `${kt}/NaikanHermesFixtureModule.kt`, `${kt}/SyntheticTransfer.kt`,
  'android/src/test/java/expo/modules/naikannetwork/SyntheticTransferTest.kt',
];

function stage(customize: (source: string) => void, verify: (output: string, result: ReturnType<typeof Bun.spawnSync>) => void) {
  const temp = mkdtempSync(join(tmpdir(), 'hermes-staging-test-'));
  const source = join(temp, 'source');
  const output = join(temp, 'project');
  try {
    for (const file of [
      `${fixture}/prepare.sh`, `${project}/app.json`, `${project}/entry.tsx`, `${project}/transfer.ts`,
      'bun.lock', 'package.json', 'src/platform/androidGitHubNetwork.ts', 'src/core/githubTransport.ts',
      `modules/naikan-github-network/${kt}/BridgeExchanges.kt`,
      ...nativeFiles.map(path => `${project}/${moduleDir}/${path}`),
    ]) {
      const dest = join(source, file);
      mkdirSync(dirname(dest), {recursive: true});
      copyFileSync(join(import.meta.dir, '..', file), dest);
    }
    customize(source);
    verify(output, Bun.spawnSync(['bash', join(source, fixture, 'prepare.sh'), output]));
  } finally {
    rmSync(temp, {recursive: true, force: true});
  }
}

test('stages exactly the allowlisted fixture module files, excluding generated and linked extras', () => {
  stage(source => {
    const dir = join(source, project, moduleDir);
    mkdirSync(join(dir, 'android/build'), {recursive: true});
    writeFileSync(join(dir, 'android/build/local.txt'), 'synthetic extra');
    symlinkSync('android/build/local.txt', join(dir, 'local-link'));
    mkdirSync(join(source, project, 'modules/stray-module'));
  }, (output, result) => {
    expect(result.stderr?.toString()).toBe('');
    expect(result.exitCode).toBe(0);
    expect(readdirSync(join(output, 'modules'))).toEqual(['naikan-hermes-fixture']);
    const files = readdirSync(join(output, moduleDir), {recursive: true, withFileTypes: true})
      .filter(entry => !entry.isDirectory())
      .map(entry => join(entry.parentPath, entry.name).slice(join(output, moduleDir).length + 1));
    expect(files.sort()).toEqual([...nativeFiles, `${kt}/BridgeExchanges.kt`].sort());
  });
});

test('refuses a non-regular allowlisted module entry', () => {
  stage(source => {
    const path = join(source, project, moduleDir, 'package.json');
    rmSync(path);
    mkdirSync(path);
  }, (output, result) => {
    expect(result.exitCode).not.toBe(0);
    expect(result.stderr?.toString()).toContain('Expected regular fixture source');
    expect(existsSync(output)).toBe(false);
  });
});

test.each([
  `${project}/${moduleDir}/package.json`,
  `${project}/${moduleDir}/android/src/main`,
  `modules/naikan-github-network/${kt}/BridgeExchanges.kt`,
])('refuses a symlink in required source %s', path => {
  stage(source => {
    const link = join(source, path);
    renameSync(link, `${link}.real`);
    symlinkSync(`${link}.real`, link);
  }, (output, result) => {
    expect(result.exitCode).not.toBe(0);
    expect(result.stderr?.toString()).toContain('symlink');
    expect(existsSync(output)).toBe(false);
  });
});
