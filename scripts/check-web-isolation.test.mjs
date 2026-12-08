import { expect, test } from 'bun:test';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const checker = fileURLToPath(new URL('./check-web-isolation.mjs', import.meta.url));
const client = 'client/_expo/static/js/web/entry.js';
const server = 'server/_expo/server/render.js';
const fixture = '/src/ui/fixture.ts';
const basicMap = (...sources) => ({ version: 3, sources, names: [], mappings: 'AAAA' });
const indexedMap = (...sources) => ({ version: 3, sections: [{ offset: { line: 0, column: 0 }, map: basicMap(...sources) }] });

function runCheck(overrides = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'fixture-export-'));
  try {
    const files = {
      [client]: 'globalThis.demo = true;',
      [`${client}.map`]: indexedMap(fixture),
      [server]: 'module.exports = {};',
      [`${server}.map`]: basicMap(fixture),
      ...overrides,
    };
    for (const [path, content] of Object.entries(files)) {
      if (content === null) continue;
      const destination = join(dir, path);
      mkdirSync(dirname(destination), { recursive: true });
      writeFileSync(destination, typeof content === 'string' ? content : JSON.stringify(content));
    }
    const result = spawnSync(process.execPath, [checker, dir], { encoding: 'utf8' });
    if (result.error) throw result.error;
    return result;
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

test('passes a fixture-only browser and server export with separate maps', () => {
  const result = runCheck();
  expect(result.stderr).toBe('');
  expect(result.status).toBe(0);
});

test('rejects a native adapter hidden in a nested indexed map', () => {
  const result = runCheck({ [`${client}.map`]: {
    version: 3, sections: [{ offset: { line: 0, column: 0 }, map: indexedMap(fixture, '..\\src\\platform\\githubFetch.native.ts') }],
  } });
  expect(result.status).toBe(1);
  expect(result.stderr).toContain('native/auth module');
});

test('rejects auth source in a lazy browser chunk', () => {
  const chunk = 'client/_expo/static/js/web/connection.js';
  const result = runCheck({ [chunk]: 'globalThis.demo = true;', [`${chunk}.map`]: basicMap('/src/core/githubDevice.ts') });
  expect(result.status).toBe(1);
  expect(result.stderr).toContain('native/auth module');
});

test('rejects SecureStore even when it is only listed in a server map', () => {
  const result = runCheck({ [`${server}.map`]: basicMap(fixture, '/node_modules/expo-secure-store/build/SecureStore.js') });
  expect(result.status).toBe(1);
  expect(result.stderr).toContain('native/auth module');
});

test('rejects an API endpoint in generated server JavaScript', () => {
  const result = runCheck({ [server]: 'globalThis.example = "https://api.github.com/user";' });
  expect(result.status).toBe(1);
  expect(result.stderr).toContain('GitHub endpoint');
});

test('rejects web auth markers in embedded source even if minified away', () => {
  const result = runCheck({ [`${client}.map`]: { ...basicMap(fixture), sourcesContent: ['const login = "https://github.com/login/device";'] } });
  expect(result.status).toBe(1);
  expect(result.stderr).toContain('GitHub endpoint');
});

test('rejects absent source maps rather than passing without evidence', () => {
  const result = runCheck({ [`${server}.map`]: null });
  expect(result.status).toBe(1);
  expect(result.stderr).toContain('Missing source map');
});

test('rejects an orphan source map that would otherwise go uninspected', () => {
  const result = runCheck({ [`${client}.orphan.map`]: basicMap('/src/core/githubTransport.ts') });
  expect(result.status).toBe(1);
  expect(result.stderr).toContain('Unexpected source map');
});

test('rejects malformed source maps', () => {
  const result = runCheck({ [`${server}.map`]: '{' });
  expect(result.status).toBe(1);
  expect(result.stderr).toContain('Invalid source map');
});

test('rejects maps that do not identify the browser fixture', () => {
  const result = runCheck({ [`${client}.map`]: basicMap('/node_modules/example/index.js') });
  expect(result.status).toBe(1);
  expect(result.stderr).toContain('fixture source');
});

test('rejects an export missing the server bundle and maps', () => {
  const result = runCheck({ [server]: null, [`${server}.map`]: null });
  expect(result.status).toBe(1);
  expect(result.stderr).toContain('browser and SSR bundles');
});
