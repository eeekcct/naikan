#!/bin/sh
set -eu

module=$(CDPATH= cd -- "$(dirname -- "$0")/.." && pwd)
main="$module/android/src/main/java/expo/modules/naikanstorage"
instrument="$module/android/src/androidTest/java/expo/modules/naikanstorage"
javac=${JAVA_HOME:+$JAVA_HOME/bin/}javac
java=${JAVA_HOME:+$JAVA_HOME/bin/}java
out=$(mktemp -d "${TMPDIR:-/tmp}/naikan-storage-test.XXXXXX")
trap 'rm -rf -- "$out"' EXIT

"$javac" --release 17 -Xlint:all -Werror -d "$out" \
  "$main/PrivateStorage.java" "$main/PrivateReading.java" "$main/PrivateContentCache.java" "$main/CacheMailbox.java" \
  "$module/tests/PrivateStorageTest.java" "$module/tests/CacheMailboxTest.java"
"$java" -Djava.io.tmpdir="$out" -cp "$out" expo.modules.naikanstorage.PrivateStorageTest
"$java" -Djava.io.tmpdir="$out" -cp "$out" expo.modules.naikanstorage.CacheMailboxTest
printf '%s\n' 'Host storage tests passed'

if [ "$#" -ne 0 ]; then
  "$javac" --release 17 -Xlint:all -Werror -cp "$1" -d "$out" \
    "$main"/*.java \
    "$instrument/StorageFixtureInstrumentation.java"
  printf '%s\n' 'Android fixture sources compiled against SDK API signatures (not run)'
fi