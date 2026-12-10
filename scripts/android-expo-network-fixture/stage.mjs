import {copyFileSync, lstatSync, mkdirSync, readFileSync, realpathSync, writeFileSync} from 'node:fs';
import {dirname, join, resolve} from 'node:path';
import {fileURLToPath} from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, '../..');
const fixture = join(here, 'project');
const android = 'android/src/main/java/expo/modules/naikannetwork';
const source = join(root, 'modules/naikan-github-network');
const modulePath = 'modules/expo-network-fixture';
if (process.argv.length !== 3) throw Error('Usage: bun stage.mjs <new-app-dir>');
const dest = resolve(process.argv[2]);

function regular(base, relative) {
  let current = base;
  const parts = relative.split('/');
  for (const part of parts.slice(0, -1)) {
    current = join(current, part);
    if (!lstatSync(current).isDirectory()) throw Error('Invalid fixture source directory');
  }
  const file = join(current, parts.at(-1));
  if (!lstatSync(file).isFile() || realpathSync(file) !== file) throw Error('Invalid fixture source file');
  return file;
}
function output(path) {
  const file = join(dest, path);
  mkdirSync(dirname(file), {recursive: true});
  return file;
}
function copy(base, from, to = from) { copyFileSync(regular(base, from), output(to)); }
function json(path, data) { writeFileSync(output(path), JSON.stringify(data, null, 2) + '\n'); }

mkdirSync(dest); // No overlay on an existing app.
for (const file of ['bun.lock', 'tsconfig.json', 'src/core/githubTransport.ts', 'src/platform/githubFetchAdapter.ts',
  'src/platform/androidGitHubNetwork.ts']) copy(root, file);
for (const file of ['entry.tsx', 'run.ts', 'scenarios.json']) copy(fixture, file);
for (const file of ['android/build.gradle', `${android}/BridgeExchanges.kt`]) copy(source, file, `${modulePath}/${file}`);
for (const file of ['android/src/main/AndroidManifest.xml', 'android/src/main/res/xml/fixture_network_security.xml',
  `${android}/ExpoNetworkFixtureModule.kt`, `${android}/ReceiveMeasurement.kt`, `${android}/StorageAttribution.kt`,
  `${android}/StartupStorageProvider.kt`, `${android}/WindowAdmission.kt`]) copy(fixture, file, `${modulePath}/${file}`);

// Only the staged fixture counts bytes at the real source read; even the refused sentinel is counted.
const boundary = readFileSync(regular(source, `${android}/BoundedNetwork.kt`), 'utf8');
const read = 'val n = body.byteStream().read(bytes)';
if (boundary.split(read).length !== 2) throw Error('Unexpected native read site; re-audit probe');
writeFileSync(output(`${modulePath}/${android}/BoundedNetwork.kt`), boundary.replace(read,
  'val n = ObserveRead.enter { body.byteStream().read(bytes) }'));

const pkg = JSON.parse(readFileSync(regular(root, 'package.json'), 'utf8'));
pkg.main = './entry.tsx';
pkg.expo = {autolinking: {android: {exclude: ['expo-secure-store', 'expo-web-browser']}}};
json('package.json', pkg);
json(`${modulePath}/package.json`, {name: 'expo-network-fixture', version: '0.0.1', private: true});
json(`${modulePath}/expo-module.config.json`, {platforms: ['android'], android: {modules: ['expo.modules.naikannetwork.ExpoNetworkFixtureModule']}});
json('app.json', {expo: {name: 'Naikan NET-01 Single Tablet', slug: 'naikan-expo-network-single', version: '1.0.0',
  platforms: ['android'], jsEngine: 'hermes', updates: {enabled: false}, android: {package: 'org.naikan.exponetworksingle', allowBackup: false}}});
