const { withDangerousMod } = require('expo/config-plugins');
const fs = require('node:fs/promises');
const path = require('node:path');

// SDK 58: GLView extends TextureView, so ExpoView's reflection rule misses it.
// Preserve the parameter names in DEX too so the APK check can match the exact signature.
const rules = [
  '-keep,includedescriptorclasses class expo.modules.gl.GLView { public <init>(android.content.Context, expo.modules.kotlin.AppContext); }',
  '-keep class expo.modules.gl.GLContext { public void flush(); }',
];

function keepGlEntrypoints(source) {
  const existing = new Set(source.split(/\r?\n/));
  const missing = rules.filter((rule) => !existing.has(rule));
  if (!missing.length) return source;
  return source + '\n# expo-gl view factory and JNI callback\n' + missing.join('\n') + '\n';
}

module.exports = (config) =>
  withDangerousMod(config, [
    'android',
    async (mod) => {
      const file = path.join(mod.modRequest.platformProjectRoot, 'app', 'proguard-rules.pro');
      const source = await fs.readFile(file, 'utf8');
      const next = keepGlEntrypoints(source);
      if (next !== source) await fs.writeFile(file, next);
      return mod;
    },
  ]);

module.exports.keepGlEntrypoints = keepGlEntrypoints;
