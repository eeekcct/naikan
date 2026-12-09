#!/usr/bin/env bash
# Stage only the fixture composition and the exact shipped mailbox/JS reader.
set -euo pipefail

out=${1:?Usage: bash scripts/android-hermes-fixture/prepare.sh NEW_PROJECT_DIR}
fixture=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)
root=$(cd -- "$fixture/../.." && pwd)
relative=scripts/android-hermes-fixture/project
module=modules/naikan-hermes-fixture
kt=android/src/main/java/expo/modules/naikannetwork
mailbox=modules/naikan-github-network/$kt/BridgeExchanges.kt
module_files=(
  package.json
  expo-module.config.json
  android/build.gradle
  android/src/main/AndroidManifest.xml
  "$kt/NaikanHermesFixtureModule.kt"
  "$kt/SyntheticTransfer.kt"
  android/src/test/java/expo/modules/naikannetwork/SyntheticTransferTest.kt
)
shipping_files=(bun.lock src/platform/androidGitHubNetwork.ts src/core/githubTransport.ts)
project_files=(app.json entry.tsx transfer.ts)

require_regular_source() {
  local source="$root/$1" component="$root/$1"
  while [[ $component != "$root" ]]; do
    if [[ -L $component ]]; then
      printf 'Refusing symlink in fixture source: %s\n' "${component#"$root/"}" >&2
      exit 1
    fi
    component=${component%/*}
  done
  if [[ ! -f $source ]]; then
    printf 'Expected regular fixture source: %s\n' "$1" >&2
    exit 1
  fi
}

# Validate the entire allowlist before creating the destination. Ignore all unlisted files.
for file in package.json "$mailbox" "${shipping_files[@]}" "${project_files[@]/#/$relative/}" \
    "${module_files[@]/#/$relative/$module/}"; do
  require_regular_source "$file"
done

mkdir -- "$out"
out=$(cd -- "$out" && pwd)
stage() {
  local dest="$out/$2"
  mkdir -p -- "${dest%/*}"
  cp -- "$root/$1" "$dest"
}
for file in "${shipping_files[@]}"; do stage "$file" "$file"; done
stage "$relative/app.json" app.json
for file in entry.tsx transfer.ts; do stage "$relative/$file" "$relative/$file"; done
for file in "${module_files[@]}"; do stage "$relative/$module/$file" "$module/$file"; done
stage "$mailbox" "$module/$kt/BridgeExchanges.kt"
node --input-type=module - "$root/package.json" "$out/package.json" "$relative/entry.tsx" <<'JS'
import fs from 'node:fs';
const [original, output, main] = process.argv.slice(2);
const {name, version, dependencies, devDependencies} = JSON.parse(fs.readFileSync(original, 'utf8'));
fs.writeFileSync(output, JSON.stringify({
  name, version, private: true, main, dependencies, devDependencies,
  expo: {autolinking: {android: {exclude: ['expo-secure-store', 'expo-web-browser']}}},
}, null, 2) + '\n');
JS
