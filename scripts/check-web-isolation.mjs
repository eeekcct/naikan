// Usage: node scripts/check-web-isolation.mjs <expo-web-export-directory>
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join, resolve } from 'node:path';

const fixture = /(?:^|\/)src\/ui\/fixture\.ts$/;
const nativeOrAuthSource = /(?:^|\/)(?:src\/(?:connection\/|platform\/|core\/(?:github[^/]*|session)\.[cm]?[jt]sx?$|integration\/repository-data\.[cm]?[jt]sx?$|.*\.native\.[cm]?[jt]sx?$)|node_modules\/(?:expo-secure-store|expo-web-browser)(?:\/|$))/i;
const forbiddenMarkers = [
  [/api\.github\.com|github\.com\/login\/(?:device|oauth)|\/login\/(?:device\/code|oauth\/access_token)/i, 'GitHub endpoint'],
  [/ExpoSecureStore|expo-secure-store|ExpoWebBrowser|expo-web-browser|NativeGitHubFetch/i, 'native/auth adapter marker'],
  [/EXPO_PUBLIC_[A-Z0-9_]*(?:GITHUB|CLIENT_ID)/i, 'public auth configuration marker'],
];

function* filesUnder(root, prefix = '') {
  for (const entry of readdirSync(join(root, prefix), { withFileTypes: true })) {
    const name = `${prefix}${entry.name}`;
    if (entry.isDirectory()) yield* filesUnder(root, `${name}/`);
    else if (entry.isFile()) yield name;
  }
}

function checkText(text, artifact) {
  for (const [pattern, label] of forbiddenMarkers) {
    // Keep diagnostics limited to the artifact, never echo bundled source or values.
    if (pattern.test(text)) throw Error(`${label} found in ${artifact}`);
  }
}

function inspectMap(map, artifact) {
  const invalid = () => Error(`Invalid source map: ${artifact}`);
  if (map?.version !== 3) throw invalid();
  // Metro emits indexed maps for browser chunks and a flat map for SSR.
  if (Array.isArray(map.sections) && map.sections.length) {
    return map.sections.map(section => inspectMap(section?.map, artifact)).some(Boolean);
  }
  if (!Array.isArray(map.sources) || !map.sources.length || typeof map.mappings !== 'string') throw invalid();
  if (map.sourceRoot != null && typeof map.sourceRoot !== 'string') throw invalid();
  let includesFixture = false;
  for (const source of map.sources) {
    if (typeof source !== 'string') throw invalid();
    const rooted = map.sourceRoot && !source.startsWith('/') ? `${map.sourceRoot}/${source}` : source;
    const normalized = rooted.replaceAll('\\', '/').replace(/[?#].*$/, '');
    if (nativeOrAuthSource.test(normalized)) throw Error(`Blocked native/auth module in ${artifact}`);
    includesFixture ||= fixture.test(normalized);
  }
  if (map.sourcesContent != null) {
    if (!Array.isArray(map.sourcesContent) || map.sourcesContent.length !== map.sources.length) throw invalid();
    for (const content of map.sourcesContent) {
      if (content === null) continue;
      if (typeof content !== 'string') throw invalid();
      checkText(content, artifact);
    }
  }
  return includesFixture;
}

function checkExport(root) {
  const artifacts = [...filesUnder(root)];
  const bundles = artifacts.filter(name => /\.[cm]?js$/.test(name));
  const expectedMaps = new Set(bundles.map(name => `${name}.map`));
  for (const artifact of artifacts) {
    if (artifact.endsWith('.map') && !expectedMaps.has(artifact)) throw Error(`Unexpected source map: ${artifact}`);
  }
  const browser = 'client/_expo/static/js/web/';
  const server = 'server/_expo/server/';
  if (!bundles.some(name => name.startsWith(browser)) || !bundles.includes(`${server}render.js`)) {
    throw Error('Expected both browser and SSR bundles in the Expo web export');
  }
  const fixtureSurfaces = new Set();
  for (const bundle of bundles) {
    checkText(readFileSync(join(root, bundle), 'utf8'), bundle);
    const mapPath = `${bundle}.map`;
    if (!existsSync(join(root, mapPath))) throw Error(`Missing source map: ${mapPath}`);
    let map;
    try {
      map = JSON.parse(readFileSync(join(root, mapPath), 'utf8'));
    } catch {
      throw Error(`Invalid source map: ${mapPath}`);
    }
    if (inspectMap(map, mapPath)) {
      if (bundle.startsWith(browser)) fixtureSurfaces.add('browser');
      if (bundle.startsWith(server)) fixtureSurfaces.add('SSR');
    }
  }
  if (fixtureSurfaces.size !== 2) throw Error('Expected fixture source in both browser and SSR source maps');
  process.stdout.write(`Fixture isolation verified: ${bundles.length} web bundles and their source maps (browser and SSR).\n`);
}

try {
  const [outputDir, ...extra] = process.argv.slice(2);
  if (!outputDir || extra.length) throw Error('Usage: node scripts/check-web-isolation.mjs <expo-web-export-directory>');
  const root = resolve(outputDir);
  if (!existsSync(root)) throw Error('Expo web export directory does not exist');
  checkExport(root);
} catch (error) {
  process.stderr.write(`Web isolation check failed: ${error.code ? 'Cannot read export files' : error.message}\n`);
  process.exitCode = 1;
}
