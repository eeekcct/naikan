// Standalone, test-only APK. No CI, EAS, GitHub App credentials, or device install.
import { spawnSync } from 'node:child_process';
import { existsSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import process from 'node:process';

const root = fileURLToPath(new URL('../', import.meta.url));
const android = join(root, 'android');
const windows = process.platform === 'win32';
const env = { ...process.env, EXPO_NO_DOTENV: '1', EXPO_NO_TELEMETRY: '1' };
function run(command, args, cwd = root, shell = false) {
  const result = spawnSync(command, args, { cwd, env, shell, stdio: 'inherit' });
  if (result.error || result.status !== 0) throw new Error(`${command} failed: ${result.error?.message ?? (result.status ?? result.signal)}`);
}
try {
  if (!env.ANDROID_HOME && !env.ANDROID_SDK_ROOT) throw new Error('Set ANDROID_HOME to the installed Android SDK folder.');
  if (!existsSync(env.ANDROID_HOME || env.ANDROID_SDK_ROOT)) throw new Error('Android SDK folder does not exist.');
  run('java', ['-version']);
  if (existsSync(android)) throw new Error('Use a fresh fixture worktree without android/; this script never overwrites native project files.');
  run('bun', ['x', '--no-install', 'expo', 'prebuild', '--platform', 'android', '--no-install']);
  run(windows ? 'gradlew.bat' : './gradlew', [':app:assembleRelease', '-PreactNativeArchitectures=arm64-v8a', '--no-daemon', '--max-workers=2'], android, windows);
  const apk = join(android, 'app', 'build', 'outputs', 'apk', 'release', 'app-release.apk');
  if (statSync(apk).size === 0) throw new Error('APK is empty.');
  console.log(`Fixture APK: ${apk}`);
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
