const { withDangerousMod } = require('expo/config-plugins');
const fs = require('node:fs/promises');
const path = require('node:path');

// expo-gl's EXGLContextPrepare looks up flush()V by name on the Java receiver.
// Keep the class name too so we can check the actual DEX after R8 runs.
const rule = '-keep class expo.modules.gl.GLContext { public void flush(); }';

function keepGlCallback(source) {
  if (source.split(/\r?\n/).includes(rule)) return source;
  return source + '\n# expo-gl JNI callback (EXGLJniApi.cpp)\n' + rule + '\n';
}

module.exports = (config) =>
  withDangerousMod(config, [
    'android',
    async (mod) => {
      const file = path.join(mod.modRequest.platformProjectRoot, 'app', 'proguard-rules.pro');
      const source = await fs.readFile(file, 'utf8');
      const next = keepGlCallback(source);
      if (next !== source) await fs.writeFile(file, next);
      return mod;
    },
  ]);

module.exports.keepGlCallback = keepGlCallback;
