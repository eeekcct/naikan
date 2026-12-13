// Keep Android Overview snapshots free of Brain data. Generated native files
// are modified only during Expo prebuild, and template drift fails the build.
const { withMainActivity } = require('expo/config-plugins');

function protectRecents(source) {
  const marker = '// naikan: protect recents';
  if (source.includes(marker)) return source;
  const anchor = /override fun onCreate\(savedInstanceState: Bundle\?\)\s*\{/g;
  const matches = [...source.matchAll(anchor)];
  if (matches.length !== 1) throw new Error('Naikan: expected one Kotlin MainActivity.onCreate');
  return source.replace(anchor, match => match + '\n    ' + marker + '\n' +
    '    if (android.os.Build.VERSION.SDK_INT >= 33) {\n' +
    '      setRecentsScreenshotEnabled(false)\n' +
    '    } else {\n' +
    '      window.addFlags(android.view.WindowManager.LayoutParams.FLAG_SECURE)\n' +
    '    }\n');
}
module.exports = config => withMainActivity(config, config => {
  if (config.modResults.language !== 'kt') throw new Error('Naikan: Kotlin MainActivity required');
  config.modResults.contents = protectRecents(config.modResults.contents);
  return config;
});
module.exports.protectRecents = protectRecents;
