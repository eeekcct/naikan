#!/usr/bin/env bash
# Build one test-only self-instrumenting APK, not the Naikan application.
set -euo pipefail

out=${1:?Usage: bash scripts/android-network-fixture/build.sh NEW_OUTPUT_DIR or --hermes-host-tests}
fixture=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)
root=$(cd -- "$fixture/../.." && pwd)
src="$root/modules/naikan-github-network/android/src"
main="$src/main/java/expo/modules/naikannetwork"
tests="$src/test/java/expo/modules/naikannetwork"
java=${JAVA_HOME:+$JAVA_HOME/bin/}java
keytool=${JAVA_HOME:+$JAVA_HOME/bin/}keytool
if [[ $out != --hermes-host-tests ]]; then
  sdk=${ANDROID_HOME:-${ANDROID_SDK_ROOT:-}}
  platform=${ANDROID_FIXTURE_PLATFORM_JAR:-${sdk:?Set ANDROID_HOME or ANDROID_FIXTURE_PLATFORM_JAR}/platforms/android-33/android.jar}
  tools=${ANDROID_FIXTURE_BUILD_TOOLS:-${sdk:?Set ANDROID_HOME or ANDROID_FIXTURE_BUILD_TOOLS}/build-tools/35.0.0}
  aapt=${ANDROID_FIXTURE_AAPT:-$tools/aapt}

  mkdir -- "$out"
  out=$(cd -- "$out" && pwd)
fi
work=$(mktemp -d)
trap 'rm -rf -- "$work"' EXIT
mkdir "$work/jars" "$work/dex"
compiler=() runtime=()
while read -r scope sha path; do
  [[ $scope == \#* || -z $scope ]] && continue
  name=${path##*/}
  jar="$work/jars/$name"
  if [[ -n ${ANDROID_FIXTURE_JARS:-} ]]; then
    cp -- "$ANDROID_FIXTURE_JARS/$name" "$jar"
  else
    curl --fail --silent --show-error --retry 2 --proto '=https' \
      "https://repo.maven.apache.org/maven2/$path" --output "$jar"
  fi
  printf '%s  %s\n' "$sha" "$jar" | sha256sum --strict --check --status
  case "$scope" in
    compiler) compiler+=("$jar") ;;
    runtime) runtime+=("$jar") ;;
    both) compiler+=("$jar"); runtime+=("$jar") ;;
    *) exit 1 ;;
  esac
done < "$fixture/jars.lock"
cpath=$(IFS=:; printf '%s' "${compiler[*]}")
rpath=$(IFS=:; printf '%s' "${runtime[*]}")
compile() {
  "$java" -cp "$cpath" org.jetbrains.kotlin.cli.jvm.K2JVMCompiler \
    -no-stdlib -no-reflect -jvm-target 1.8 "$@"
}

sources=("$main/BoundedNetwork.kt" "$main/BridgeExchanges.kt")
if [[ $out == --hermes-host-tests ]]; then
  module="$root/scripts/android-hermes-fixture/project/modules/naikan-hermes-fixture/android/src"
  compile -classpath "$rpath" -d "$work/host.jar" "${sources[@]}" \
    "$module/main/java/expo/modules/naikannetwork/SyntheticTransfer.kt" \
    "$module/test/java/expo/modules/naikannetwork/SyntheticTransferTest.kt" \
    "$tests/BridgeExchangesTest.kt"
  "$java" -cp "$work/host.jar:$rpath" org.junit.runner.JUnitCore \
    expo.modules.naikannetwork.SyntheticTransferTest expo.modules.naikannetwork.BridgeExchangesTest
  exit 0
fi
compile -classpath "$rpath" -d "$work/host.jar" "${sources[@]}" "$tests/"*.kt
"$java" -cp "$work/host.jar:$rpath" org.junit.runner.JUnitCore \
  expo.modules.naikannetwork.BoundedNetworkTest \
  expo.modules.naikannetwork.BridgeExchangesTest \
  expo.modules.naikannetwork.NetworkLoopbackFixtureTest

compile -classpath "$platform:$rpath" -d "$work/probe.jar" "${sources[@]}" \
  "$tests/NetworkLoopbackFixtureTest.kt" "$fixture/NetworkFixtureInstrumentation.kt"
"$java" -cp "$tools/lib/d8.jar" com.android.tools.r8.D8 \
  --release --min-api 26 --lib "$platform" --output "$work/dex" "$work/probe.jar" "${runtime[@]}"
"$aapt" package -M "$fixture/AndroidManifest.xml" -I "$platform" -F "$work/unsigned.apk"
(cd -- "$work/dex" && "$aapt" add "$work/unsigned.apk" classes*.dex)

# Disposable fixture signing key; never written to the artifact directory.
"$keytool" -genkeypair -keystore "$work/fixture.p12" -storetype PKCS12 -storepass fixture-only \
  -alias fixture -keyalg RSA -keysize 2048 -dname 'CN=Naikan Network Fixture' -validity 30
signer() { "$java" -jar "$tools/lib/apksigner.jar" "$@"; }
signed="$work/network-fixture.apk"
signer sign --ks "$work/fixture.p12" --ks-pass pass:fixture-only --v4-signing-enabled false \
  --out "$signed" "$work/unsigned.apk"
signer verify --print-certs "$signed"
badging=$("$aapt" dump badging "$signed")
[[ $badging == *"package: name='org.naikan.networkfixture'"* ]]
manifest=$("$aapt" dump xmltree "$signed" AndroidManifest.xml)
[[ $manifest == *'android:name(0x01010003)="expo.modules.naikannetwork.NetworkFixtureInstrumentation"'* ]]
[[ $manifest == *'android:targetPackage(0x01010021)="org.naikan.networkfixture"'* ]]
[[ $manifest == *'android:testOnly(0x01010272)=(type 0x12)0xffffffff'* ]]
listing=$("$aapt" list "$signed")
grep -Fxq 'classes.dex' <<< "$listing"
cp -- "$signed" "$out/network-fixture.apk"
sha256sum "$out/network-fixture.apk"
