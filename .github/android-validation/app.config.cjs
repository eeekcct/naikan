// Validation-only config. Copied into the disposable exact Draft checkout, never committed there.
const { withAndroidManifest, withAppBuildGradle } = require('expo/config-plugins');

function withoutReleaseSigning(text) {
  const stock = /(^    buildTypes \{\r?\n        debug \{\r?\n            signingConfig signingConfigs\.debug\r?\n        \}\r?\n        release \{\r?\n(?:            \/\/[^\r\n]*\r?\n)*)            signingConfig signingConfigs\.debug(?=\r?$)/m;
  if (!stock.test(text) || (text.match(/signingConfig signingConfigs\.debug/g) || []).length !== 2) {
    throw new Error('Pinned Expo release signing template changed');
  }
  return text.replace(stock, '$1            signingConfig null');
}

function validation({ config }) {
  const { ios, ...androidConfig } = config;
  const result = withAndroidManifest({
    ...androidConfig,
    name: 'Naikan Android Validation 8b50bf5a',
    slug: 'naikan-android-validation',
    scheme: 'naikan-validation-draft8b50bf5a',
    android: {
      ...config.android,
      package: 'com.example.androidvalidation.draft8b50bf5a',
      allowBackup: false,
      blockedPermissions: [...new Set([
        ...(config.android?.blockedPermissions ?? []),
        'android.permission.SYSTEM_ALERT_WINDOW',
        'android.permission.READ_EXTERNAL_STORAGE',
        'android.permission.WRITE_EXTERNAL_STORAGE',
      ])],
    },
  }, (mod) => {
    const app = mod.modResults.manifest.application?.[0];
    if (!app?.$) throw new Error('No generated application manifest');
    app.$['android:testOnly'] = 'true';
    app.$['android:usesCleartextTraffic'] = 'false';
    return mod;
  });
  return withAppBuildGradle(result, (mod) => {
    if (mod.modResults.language !== 'groovy') throw new Error('Expected pinned Groovy template');
    mod.modResults.contents = withoutReleaseSigning(mod.modResults.contents);
    return mod;
  });
}

module.exports = validation;
module.exports.withoutReleaseSigning = withoutReleaseSigning;
