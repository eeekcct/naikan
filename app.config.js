// Android acceptance builds are isolated from the eventual release package.
module.exports = ({config}) => {
  const variant = process.env.NAIKAN_ANDROID_PREVIEW;
  if (variant === undefined || variant === '0') return config;
  if (variant !== '1') throw new Error('Invalid NAIKAN_ANDROID_PREVIEW');
  if (config.android?.package !== 'io.github.eeekcct.naikan') {
    throw new Error('Unexpected Android production application ID');
  }
  const raw = process.env.NAIKAN_PREVIEW_VERSION_CODE;
  const versionCode = raw === undefined ? 1 : Number(raw);
  if (!Number.isSafeInteger(versionCode) || versionCode < 1 || versionCode > 2100000000) throw new Error('Invalid preview version code');
  return {
    ...config,
    name: 'Naikan Preview',
    scheme: 'naikan-preview',
    android: {...config.android, package: 'io.github.eeekcct.naikan.preview', versionCode},
  };
};
