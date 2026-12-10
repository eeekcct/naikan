#!/usr/bin/env bash
set -euo pipefail

if [[ $# != 1 ]]; then
  printf 'Usage: %s <new-app-dir>\n' "$0" >&2
  exit 2
fi
here=$(cd -- "$(dirname -- "$0")" && pwd)
tools=${ANDROID_HOME:?Set ANDROID_HOME}/build-tools/37.0.0
[[ -x "$tools/aapt" && -x "$tools/aapt2" && -x "$tools/apksigner" ]]
export CI=1 EXPO_NO_TELEMETRY=1 EXPO_NO_DOTENV=1
bun --no-env-file "$here/stage.mjs" "$1"
cd -- "$1"
bun --no-env-file install --frozen-lockfile
bun x --no-install tsc --noEmit
bun x --no-install expo prebuild --platform android --no-install
bun x --no-install expo-modules-autolinking resolve --platform android --json | node --input-type=module -e '
  import {readFileSync} from "node:fs";
  const names = JSON.parse(readFileSync(0, "utf8")).modules.map(module => module.packageName);
  if (names.filter(name => name === "expo-network-fixture").length !== 1 ||
      names.some(name => ["naikan-github-network", "expo-secure-store", "expo-web-browser"].includes(name))) {
    throw Error("Unexpected network fixture module graph");
  }
'
(cd android && ./gradlew :app:assembleRelease -PreactNativeArchitectures=arm64-v8a --no-daemon --max-workers=2)

apk=android/app/build/outputs/apk/release/app-release.apk
[[ -s "$apk" ]]
package=$("$tools/aapt" dump badging "$apk")
permissions=$("$tools/aapt" dump permissions "$apk")
policy_path=$(python3 -B "$here/resource_path.py" "$tools" "$apk")
policy=$("$tools/aapt" dump xmltree "$apk" "$policy_path")
[[ $package == *"package: name='org.naikan.exponetworkdiagnostic' "* ]]
[[ $package == *"application-label:'Naikan NET-01 Diagnostic'"* ]]
min_sdk=$(printf '%s\n' "$package" | sed -n "s/^sdkVersion:'\([0-9][0-9]*\)'$/\1/p")
[[ $min_sdk =~ ^[0-9]+$ && $min_sdk -le 33 ]]
[[ $package != *"maxSdkVersion:'"* ]] # Top-level maximum, not per-permission limits.
[[ $permissions == *android.permission.INTERNET* ]]
[[ $policy == *'127.0.0.1'* && $policy != *'github.com'* ]]
python3 - "$apk" <<'PY'
import struct, sys, zipfile
with zipfile.ZipFile(sys.argv[1]) as apk:
    abis = {x.split('/')[1] for x in apk.namelist() if x.startswith('lib/') and x.endswith('.so')}
    assert abis == {'arm64-v8a'} and 'lib/arm64-v8a/libhermesvm.so' in apk.namelist(), abis
    bundle = apk.read('assets/index.android.bundle')
    assert bundle[:8] == bytes.fromhex('c61fbc03c103191f'), 'Not Hermes bytecode'
    assert len(bundle) == struct.unpack_from('<I', bundle, 32)[0], 'Invalid bytecode file length'
PY
"$tools/apksigner" verify --min-sdk-version 33 --max-sdk-version 33 --verbose --print-certs "$apk"
sha256sum "$apk"
