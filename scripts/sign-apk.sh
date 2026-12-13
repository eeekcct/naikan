#!/usr/bin/env bash
# Run only a reviewed, trusted local copy of this script, never from a build artifact.
set -euo pipefail
umask 077

if [[ $# -lt 2 || $# -gt 3 ]]; then
  echo "Usage: bash scripts/sign-apk.sh ARTIFACT_DIRECTORY EXPECTED_COMMIT [KEYSTORE]" >&2
  exit 2
fi
dir=$(realpath -- "$1")
expected="$2"
keystore=$(realpath -- "${3:-$HOME/.keystores/naikan-preview.p12}")
[[ "$expected" =~ ^([a-f0-9]{40}|[a-f0-9]{64})$ ]] || { echo "Expected full Git commit SHA" >&2; exit 2; }
[[ -f "$keystore" ]] || { echo "Preview keystore missing" >&2; exit 2; }
sdk="${ANDROID_SDK_ROOT:-${ANDROID_HOME:-}}"
tools="${ANDROID_BUILD_TOOLS_DIR:-$sdk/build-tools/37.0.0}"
[[ -n "$sdk" || -n "${ANDROID_BUILD_TOOLS_DIR:-}" ]] || { echo "Set ANDROID_SDK_ROOT or ANDROID_BUILD_TOOLS_DIR" >&2; exit 2; }
for tool in zipalign apksigner aapt; do
  [[ -x "$tools/$tool" ]] || { echo "Missing Build Tools: $tool" >&2; exit 2; }
done
[[ $(cat "$dir/source-commit.txt") == "$expected" ]] || { echo "Source commit mismatch" >&2; exit 1; }
raw="$dir/naikan-unsigned.apk"
out="$dir/naikan-preview.apk"
[[ -f "$raw" && ! -e "$out" ]] || { echo "Missing unsigned APK or signed output already exists" >&2; exit 1; }
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
# Copy first so all subsequent checks/signing apply to the same local bytes.
cp -- "$raw" "$tmp/input.apk"
actual=$(sha256sum "$tmp/input.apk")
actual="${actual%% *}"
[[ $(cat "$dir/SHA256SUMS") == "$actual  naikan-unsigned.apk" ]] || { echo "APK checksum mismatch" >&2; exit 1; }
here=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)
python3 "$here/check-unsigned-apk.py" "$tmp/input.apk"
if "$tools/apksigner" verify "$tmp/input.apk" >/dev/null 2>&1; then
  echo "Unexpected signed APK" >&2; exit 1
fi
"$tools/aapt" dump badging "$tmp/input.apk" > "$tmp/badging.txt"
grep -Fq "package: name='io.github.eeekcct.naikan.preview'" "$tmp/badging.txt"
grep -E '^package:|^sdkVersion:|^targetSdkVersion:|^native-code:' "$tmp/badging.txt" || true
printf 'Reviewed source commit: %s\nAPK SHA-256: %s\n' "$expected" "$actual"
echo "Checksum and package checks do not establish that the CI artifact is safe."
read -r -p "Sign this reviewed preview APK with your local key? [y/N] " answer
[[ "$answer" == y || "$answer" == Y ]] || exit 1
"$tools/zipalign" -f -P 16 4 "$tmp/input.apk" "$tmp/aligned.apk"
# apksigner prompts for the local keystore password; no secret in command history.
"$tools/apksigner" sign --ks "$keystore" --ks-key-alias preview --out "$tmp/signed.apk" "$tmp/aligned.apk"
"$tools/apksigner" verify --verbose --print-certs "$tmp/signed.apk"
"$tools/zipalign" -c -P 16 4 "$tmp/signed.apk"
# Never overwrite an existing signed output.
(set -o noclobber; cat "$tmp/signed.apk" > "$out")
sha256sum "$out"
printf 'Signed APK: %s\n' "$out"
