const { withAndroidManifest, withAppBuildGradle } = require('expo/config-plugins');

function withoutReleaseSigning(text) {
  const stock = /(^    buildTypes \{\r?\n        debug \{\r?\n            signingConfig signingConfigs\.debug\r?\n        \}\r?\n        release \{\r?\n(?:            \/\/[^\r\n]*\r?\n)*)            signingConfig signingConfigs\.debug(?=\r?$)/m;
  if (!stock.test(text) || (text.match(/signingConfig signingConfigs\.debug/g) || []).length !== 2) {
    throw new Error('Pinned Expo release signing template changed');
  }
  return text.replace(stock, '$1            signingConfig null');
}

// Test packaging only. Keep the application configuration and identity intact.
function testPackaging({ config }) {
  const result = withAndroidManifest(config, (mod) => {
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

module.exports = testPackaging;
