import { copyFileSync, lstatSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, '../..');
const shared = [
  'package.json', 'bun.lock', 'tsconfig.json',
  'src/app/_layout.tsx', 'src/app/bookshelf.tsx', 'src/app/book/[book].tsx', 'src/app/read/[book].tsx',
  'src/ui/fixture.ts', 'src/ui/port.ts', 'src/ui/primitives.tsx', 'src/ui/provider.tsx', 'src/ui/reader.tsx', 'src/ui/reading.ts',
  'src/integration/reading-persistence.ts',
];
const local = [
  'src/app/index.tsx', 'src/app/connection.tsx', 'src/application/root.native.tsx', 'src/application/fixture-store.ts',
  'modules/naikan-reading-fixture/package.json', 'modules/naikan-reading-fixture/expo-module.config.json',
  'modules/naikan-reading-fixture/android/build.gradle',
  'modules/naikan-reading-fixture/android/src/main/AndroidManifest.xml',
  'modules/naikan-reading-fixture/android/src/main/java/org/naikan/readingfixture/ReadingRecord.kt',
  'modules/naikan-reading-fixture/android/src/main/java/org/naikan/readingfixture/ReadingFixtureModule.kt',
];

export function stageFixture(destination) {
  // No directory copies, symlinks, ordinary native entry or credentials.
  function copy(base, file) {
    let input = base;
    const parts = file.split('/');
    for (const part of parts.slice(0, -1)) {
      input = join(input, part);
      if (!lstatSync(input).isDirectory()) throw Error(`Not a source directory: ${input}`);
    }
    input = join(input, parts.at(-1));
    if (!lstatSync(input).isFile()) throw Error(`Not a source file: ${input}`);
    const output = join(destination, file);
    mkdirSync(dirname(output), { recursive: true });
    copyFileSync(input, output);
  }
  mkdirSync(destination); // Refuse to overwrite any existing project or app.
  for (const file of shared) copy(root, file);
  for (const file of local) copy(join(here, 'stage'), file);
  // These satisfy type-only references; Metro resolves the Android root, not the declaration.
  writeFileSync(join(destination, 'src/application/native-runtime.d.ts'), 'export type NativeApplication = never;\nexport type NativeState = never;\n');
  writeFileSync(join(destination, 'src/application/root.d.ts'), 'export { ApplicationNavigator, ApplicationProvider } from "./root.native";\n');
  const packageFile = join(destination, 'package.json');
  const pkg = JSON.parse(readFileSync(packageFile, 'utf8'));
  pkg.expo = { autolinking: { android: { exclude: ['expo-secure-store', 'expo-web-browser'] } } };
  writeFileSync(packageFile, JSON.stringify(pkg, null, 2) + '\n');
  writeFileSync(join(destination, 'app.json'), JSON.stringify({ expo: {
    name: 'Naikan Reading Fixture', slug: 'naikan-reading-fixture', version: '1.0.0',
    scheme: 'naikan-reading-fixture', platforms: ['android'], orientation: 'portrait',
    plugins: ['expo-router'], updates: { enabled: false },
    android: { package: 'org.naikan.readingfixture', blockedPermissions: ['android.permission.INTERNET'], allowBackup: false },
  } }, null, 2) + '\n');
}

if (import.meta.main) {
  if (process.argv.length !== 3) throw Error('Usage: bun scripts/android-reading-fixture/stage.mjs <new-app-dir>');
  stageFixture(resolve(process.argv[2]));
}