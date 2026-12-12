const test = require('node:test');
const assert = require('node:assert/strict');
const resolve = require('../app.config.js');
const base = require('../app.json').expo;
test('normal config preserves the production identifiers', () => {
  delete process.env.NAIKAN_ANDROID_PREVIEW;
  assert.deepEqual(resolve({config: base}), base);
  assert.equal(base.android.package, 'io.github.eeekcct.naikan');
});
test('preview application ID and scheme are isolated without mutating input', () => {
  process.env.NAIKAN_ANDROID_PREVIEW = '1';
  const before = JSON.stringify(base);
  const result = resolve({config: base});
  assert.equal(result.android.package, 'io.github.eeekcct.naikan.preview');
  assert.equal(result.name, 'Naikan Preview');
  assert.equal(result.scheme, 'naikan-preview');
  assert.equal(JSON.stringify(base), before);
  assert.throws(() => resolve({config: {...base, android: {package:'unexpected.id'}}}));
});
test('invalid preview variant fails closed', () => {
  process.env.NAIKAN_ANDROID_PREVIEW = 'yes';
  assert.throws(() => resolve({config: base}));
  delete process.env.NAIKAN_ANDROID_PREVIEW;
});
