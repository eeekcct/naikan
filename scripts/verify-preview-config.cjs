// Verify the actual resolved Expo config before generating native code.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const [file, mode] = process.argv.slice(2);
assert.ok(mode === 'preview' || mode === 'normal');
const config = JSON.parse(fs.readFileSync(file, 'utf8'));
assert.equal(config.android.package, mode === 'preview' ? 'io.github.eeekcct.naikan.preview' : 'io.github.eeekcct.naikan');
assert.equal(config.name, mode === 'preview' ? 'Naikan Preview' : 'naikan');
assert.equal(config.scheme, mode === 'preview' ? 'naikan-preview' : 'naikan');
assert.equal(config.orientation, 'default');
assert.equal(config.userInterfaceStyle, 'automatic');
console.log('Verified Expo configuration:', mode);
