#!/usr/bin/env bash
set -euo pipefail

if [[ $# != 1 ]]; then
  printf 'Usage: %s <new-app-dir>\n' "$0" >&2
  exit 2
fi
here=$(cd -- "$(dirname -- "$0")" && pwd)
tools=${ANDROID_HOME:?Set ANDROID_HOME}/build-tools/37.0.0
[[ -x "$tools/aapt" && -x "$tools/apksigner" ]]
export CI=1 EXPO_NO_TELEMETRY=1 EXPO_NO_DOTENV=1
bun "$here/stage.mjs" "$1"
cd -- "$1"
bun install --frozen-lockfile
bun x --no-install tsc --noEmit
bun x --no-install expo prebuild --platform android --no-install
(cd android && ./gradlew :app:assembleRelease -PreactNativeArchitectures=arm64-v8a --no-daemon --max-workers=2)

apk=android/app/build/outputs/apk/release/app-release.apk
[[ -s "$apk" ]]
manifest=$("$tools/aapt" dump badging "$apk")
permissions=$("$tools/aapt" dump permissions "$apk")
[[ $manifest == *"package: name='org.naikan.readingfixture'"* ]] || { echo 'Unexpected APK package' >&2; exit 1; }
[[ $permissions != *android.permission.INTERNET* ]]
entries=$(unzip -Z1 "$apk")
abis=$(awk -F/ '$1=="lib" && NF>2 && $NF ~ /\.so$/ {print $2}' <<<"$entries" | sort -u)
[[ $abis == arm64-v8a ]] || { echo "Unexpected APK ABIs: $abis" >&2; exit 1; }
grep -Fxq 'assets/index.android.bundle' <<<"$entries"
"$tools/apksigner" verify "$apk"
sha256sum "$apk"