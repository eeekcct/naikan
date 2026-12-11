#!/usr/bin/env bash
# Run the pinned host JVM tests; no APK, device, or signing.
set -euo pipefail

fixture=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)
root=$(cd -- "$fixture/../.." && pwd)
src="$root/modules/naikan-github-network/android/src"
main="$src/main/java/expo/modules/naikannetwork"
tests="$src/test/java/expo/modules/naikannetwork"
java=${JAVA_HOME:+$JAVA_HOME/bin/}java
work=$(mktemp -d)
trap 'rm -rf -- "$work"' EXIT
mkdir "$work/jars"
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

sources=("$main/BoundedNetwork.kt" "$main/BoundedHttp1Socket.kt" "$main/BridgeExchanges.kt")
compile -classpath "$rpath" -d "$work/host.jar" "${sources[@]}" "$tests/"*.kt
"$java" -cp "$work/host.jar:$rpath" org.junit.runner.JUnitCore \
  expo.modules.naikannetwork.BoundedNetworkTest \
  expo.modules.naikannetwork.BridgeExchangesTest \
  expo.modules.naikannetwork.NetworkLoopbackFixtureTest \
  expo.modules.naikannetwork.RedirectClassificationTest
