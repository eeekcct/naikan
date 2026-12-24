import { expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';

const { keepGlEntrypoints } = require('../plugins/with-android-gl.js') as {
  keepGlEntrypoints: (source: string) => string;
};
const view =
  '-keep,includedescriptorclasses class expo.modules.gl.GLView { public <init>(android.content.Context, expo.modules.kotlin.AppContext); }';
const flush = '-keep class expo.modules.gl.GLContext { public void flush(); }';

test('Android prebuild preserves the reflected GLView constructor and JNI callback', () => {
  const app = JSON.parse(readFileSync('app.json', 'utf8'));
  expect(app.expo.plugins).toContain('./plugins/with-android-gl.js');
  const existing = '# existing app rules\n-keep class unrelated.View { *; }';
  const rules = keepGlEntrypoints(existing);
  expect(rules.startsWith(existing + '\n')).toBe(true);
  expect(rules.split('\n')).toContain(view);
  expect(rules.split('\n')).toContain(flush);
  expect(rules).not.toContain('expo.modules.gl.*');
  expect(keepGlEntrypoints(rules)).toBe(rules);
  const windows = rules.replaceAll('\n', '\r\n');
  expect(keepGlEntrypoints(windows)).toBe(windows);
});

test('prebuild upgrades a project with either keep rule already installed', () => {
  for (const existing of [flush, view]) {
    const lines = keepGlEntrypoints(existing + '\r\n').split(/\r?\n/);
    expect(lines.filter((line) => line === view)).toHaveLength(1);
    expect(lines.filter((line) => line === flush)).toHaveLength(1);
  }
});
