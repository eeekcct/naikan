import { expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';

const { keepGlCallback } = require('../plugins/with-android-gl.js') as {
  keepGlCallback: (source: string) => string;
};

test('Android prebuild preserves the expo-gl JNI callback without keeping the entire package', () => {
  const app = JSON.parse(readFileSync('app.json', 'utf8'));
  expect(app.expo.plugins).toContain('./plugins/with-android-gl.js');
  const existing = '# existing app rules\n-keep class unrelated.View { *; }';
  const rules = keepGlCallback(existing);
  expect(rules.startsWith(existing + '\n')).toBe(true);
  expect(rules.split('\n')).toContain('-keep class expo.modules.gl.GLContext { public void flush(); }');
  expect(rules).not.toContain('expo.modules.gl.*');
  expect(keepGlCallback(rules)).toBe(rules);
  const windows = rules.replaceAll('\n', '\r\n');
  expect(keepGlCallback(windows)).toBe(windows);
});
