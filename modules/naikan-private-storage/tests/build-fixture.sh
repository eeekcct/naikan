#!/bin/sh
set -eu

if [ "$#" -ne 3 ]; then
  printf '%s\n' 'Usage: build-fixture.sh <API-33 android.jar> <build-tools lib dir> <output.apk>' >&2
  exit 2
fi

module=$(CDPATH= cd -- "$(dirname -- "$0")/.." && pwd)
android_jar=$1
libs=$2
output=$3
aapt=${AAPT:-aapt}
javac=${JAVA_HOME:+$JAVA_HOME/bin/}javac
java=${JAVA_HOME:+$JAVA_HOME/bin/}java
jar=${JAVA_HOME:+$JAVA_HOME/bin/}jar
keytool=${JAVA_HOME:+$JAVA_HOME/bin/}keytool
[ ! -e "$output" ] && [ ! -L "$output" ]
tmp=$(mktemp -d "${TMPDIR:-/tmp}/naikan-storage-apk.XXXXXX")
trap 'rm -rf -- "$tmp"' EXIT

sh "$module/tests/verify.sh" "$android_jar"
mkdir "$tmp/classes" "$tmp/dex"
"$javac" --release 17 -Xlint:all -Werror -cp "$android_jar" -d "$tmp/classes" \
  "$module"/android/src/main/java/expo/modules/naikanstorage/*.java \
  "$module"/android/src/androidTest/java/expo/modules/naikanstorage/*.java
"$jar" cf "$tmp/input.jar" -C "$tmp/classes" .
"$java" -cp "$libs/d8.jar" com.android.tools.r8.D8 --release --min-api 33 \
  --lib "$android_jar" --output "$tmp/dex" "$tmp/input.jar"
"$aapt" package -f -M "$module/tests/AndroidManifest.xml" -I "$android_jar" -F "$tmp/unsigned.apk"
python3 - "$tmp" <<'PY'
import sys
from pathlib import Path
from zipfile import ZIP_DEFLATED, ZipFile

tmp = Path(sys.argv[1])
with ZipFile(tmp / "unsigned.apk", "a", ZIP_DEFLATED) as archive:
    archive.write(tmp / "dex/classes.dex", "classes.dex")
PY

# Disposable fixture signer; neither the key nor its public test passphrase protects any user data.
"$keytool" -genkeypair -keystore "$tmp/fixture.p12" -storepass android -alias fixture \
  -keyalg RSA -keysize 2048 -validity 30 -dname 'CN=Disposable Naikan Fixture'
"$java" -jar "$libs/apksigner.jar" sign --ks "$tmp/fixture.p12" --ks-pass pass:android \
  --ks-key-alias fixture --v4-signing-enabled false --out "$tmp/fixture.apk" "$tmp/unsigned.apk"
"$java" -jar "$libs/apksigner.jar" verify --verbose --min-sdk-version 33 "$tmp/fixture.apk"
permissions=$("$aapt" dump permissions "$tmp/fixture.apk")
[ "$permissions" = "package: dev.naikan.storagefixture" ]
mv "$tmp/fixture.apk" "$output"
printf '%s\n' "Built verified no-permission fixture: $output"