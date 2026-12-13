// Protect all Android application windows regardless of Brain visibility. Generated native files
// are modified only during Expo prebuild, and template drift fails the build.
const { withMainActivity, withAndroidManifest, withDangerousMod, AndroidConfig } = require('expo/config-plugins');
const fs = require('node:fs/promises');
const path = require('node:path');

function protectRecents(source) {
  const marker = '// naikan: protect recents';
  if (source.includes(marker)) {
    const flag = source.indexOf('window.addFlags(android.view.WindowManager.LayoutParams.FLAG_SECURE)', source.indexOf(marker));
    const branch = source.indexOf('if (android.os.Build.VERSION.SDK_INT >= 33)', source.indexOf(marker));
    if (flag < 0 || branch < 0 || flag > branch) throw new Error('Naikan: obsolete secure-window hooks; regenerate Android with expo prebuild --clean');
    return source;
  }
  const anchor = /override fun onCreate\(savedInstanceState: Bundle\?\)\s*\{/g;
  const matches = [...source.matchAll(anchor)];
  if (matches.length !== 1) throw new Error('Naikan: expected one Kotlin MainActivity.onCreate');
  return source.replace(anchor, match => match + '\n    ' + marker + '\n' +
    '    window.addFlags(android.view.WindowManager.LayoutParams.FLAG_SECURE)\n' +
    '    if (android.os.Build.VERSION.SDK_INT >= 33) {\n' +
    '      setRecentsScreenshotEnabled(false)\n' +
    '    }\n');
}
function installLifecycle(source) {
  const marker = '// naikan: privacy lifecycle';
  if (source.includes(marker)) {
    if (!source.includes('PrivacyCover.windowFocus(this, hasFocus)') ||
        !source.includes('PrivacyCover.topResumed(this, isTopResumedActivity)')) {
      throw new Error('Naikan: obsolete privacy lifecycle hooks; regenerate Android with expo prebuild --clean');
    }
    return source;
  }
  if (/override fun (onPause|onResume|onDestroy|onWindowFocusChanged|onTopResumedActivityChanged)\s*\(/.test(source)) throw new Error('Naikan: existing activity lifecycle needs review');
  const anchor = /override fun onCreate\(savedInstanceState: Bundle\?\)\s*\{/g;
  if ([...source.matchAll(anchor)].length !== 1) throw new Error('Naikan: activity lifecycle anchor missing');
  return source.replace(anchor, match => `
  ${marker}
  override fun onResume() {
    expo.modules.naikanprivacy.PrivacyCover.resumed(this)
    super.onResume()
  }
  override fun onPause() {
    expo.modules.naikanprivacy.PrivacyCover.paused(this)
    super.onPause()
  }
  override fun onWindowFocusChanged(hasFocus: Boolean) {
    expo.modules.naikanprivacy.PrivacyCover.windowFocus(this, hasFocus)
    super.onWindowFocusChanged(hasFocus)
  }
  override fun onTopResumedActivityChanged(isTopResumedActivity: Boolean) {
    expo.modules.naikanprivacy.PrivacyCover.topResumed(this, isTopResumedActivity)
    super.onTopResumedActivityChanged(isTopResumedActivity)
  }
  override fun onDestroy() {
    expo.modules.naikanprivacy.PrivacyCover.destroyed(this)
    super.onDestroy()
  }
  ` + match);
}
const domains = ['root', 'file', 'database', 'sharedpref', 'external', 'device_root', 'device_file', 'device_database', 'device_sharedpref'];
const exclusions = domains.map(domain => '    <exclude domain="' + domain + '" path="." />').join('\n');
const extractionRules = '<?xml version="1.0" encoding="utf-8"?>\n<data-extraction-rules>\n  <cloud-backup>\n' + exclusions + '\n  </cloud-backup>\n  <device-transfer>\n' + exclusions + '\n  </device-transfer>\n</data-extraction-rules>\n';
const backupRules = '<?xml version="1.0" encoding="utf-8"?>\n<full-backup-content>\n' + exclusions + '\n</full-backup-content>\n';
module.exports = config => {
  config = withAndroidManifest(config, config => {
    const app = AndroidConfig.Manifest.getMainApplicationOrThrow(config.modResults);
    app.$['android:allowBackup'] = 'false';
    app.$['android:fullBackupContent'] = '@xml/naikan_no_backup';
    app.$['android:dataExtractionRules'] = '@xml/naikan_no_transfer';
    return config;
  });
  config = withDangerousMod(config, ['android', async config => {
    const dir = path.join(config.modRequest.platformProjectRoot, 'app/src/main/res/xml');
    await fs.mkdir(dir, { recursive: true });
    await fs.writeFile(path.join(dir, 'naikan_no_backup.xml'), backupRules);
    await fs.writeFile(path.join(dir, 'naikan_no_transfer.xml'), extractionRules);
    return config;
  }]);
  return withMainActivity(config, config => {
  if (config.modResults.language !== 'kt') throw new Error('Naikan: Kotlin MainActivity required');
  config.modResults.contents = installLifecycle(protectRecents(config.modResults.contents));
  return config;
  });
};
module.exports.protectRecents = protectRecents;

module.exports.installLifecycle = installLifecycle;

module.exports.extractionRules = extractionRules;
module.exports.backupRules = backupRules;
