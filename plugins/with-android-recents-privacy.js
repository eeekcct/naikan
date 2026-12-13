// Preserve authorization-resume shielding and backup exclusions. Generated native files
// are modified only during Expo prebuild, and template drift fails the build.
const { withMainActivity, withAndroidManifest, withDangerousMod, AndroidConfig } = require('expo/config-plugins');
const fs = require('node:fs/promises');
const path = require('node:path');

// Remove the exact legacy generated capture restriction when prebuilding an
// existing native project. Reject an unexpected version instead of silently
// retaining it. Fresh prebuilds never add capture restrictions.
function removeLegacyCaptureRestrictions(source) {
  const marker = '// naikan: protect recents';
  if (!source.includes(marker)) return source;
  const legacy = /[ \t]*\/\/ naikan: protect recents\r?\n[ \t]*window\.addFlags\(android\.view\.WindowManager\.LayoutParams\.FLAG_SECURE\)\r?\n[ \t]*if \(android\.os\.Build\.VERSION\.SDK_INT >= 33\) \{\r?\n[ \t]*setRecentsScreenshotEnabled\(false\)\r?\n[ \t]*\}\r?\n/g;
  const matches = [...source.matchAll(legacy)];
  if (matches.length !== 1) throw new Error('Naikan: obsolete capture hooks; regenerate Android with expo prebuild --clean');
  const output = source.replace(legacy, '');
  if (output.includes(marker)) throw new Error('Naikan: duplicate legacy capture hook');
  return output;
}
function installLifecycle(source) {
  const marker = '// naikan: privacy lifecycle';
  if (source.includes(marker)) return source;
  if (/override fun (onPause|onResume|onDestroy)\s*\(/.test(source)) throw new Error('Naikan: existing activity lifecycle needs review');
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
  config.modResults.contents = installLifecycle(removeLegacyCaptureRestrictions(config.modResults.contents));
  return config;
  });
};
module.exports.removeLegacyCaptureRestrictions = removeLegacyCaptureRestrictions;

module.exports.installLifecycle = installLifecycle;

module.exports.extractionRules = extractionRules;
module.exports.backupRules = backupRules;
