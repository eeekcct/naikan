# Android preview (not a release)

The workflow builds a **genuinely unsigned** standalone arm64 APK using Expo SDK 58, CNG, JDK 17 and Gradle. GitHub Actions receives no signing key or password, and does not sign even with a disposable key. The isolated package is `io.github.eeekcct.naikan.preview`, with increasing versionCode based on the workflow run number. No EAS account or local Android Studio is required.

## Build
1. Merge the reviewed workflow into main, then manually dispatch Actions > Android preview APK on main.
2. Check the workflow's source commit and review the code/build provenance. Download the `naikan-unsigned-arm64-<run-id>` artifact ZIP and extract into a local directory.
3. The artifact contains `naikan-unsigned.apk`, `SHA256SUMS`, `source-commit.txt` and `badging.txt`. It cannot be installed until signed locally. CI checks for absence of standard signing metadata and verifies package ID; neither these checks nor the artifact checksum prove that the APK is trustworthy.
4. Only the trusted local signing script and key should be used on the signer machine. Do not execute scripts supplied by the artifact.

## One-time local setup (Linux / WSL)

Install JDK and Android SDK command-line tools plus Build Tools 37.0.0 using the SDK manager. Set ANDROID_SDK_ROOT to the SDK directory (or ANDROID_BUILD_TOOLS_DIR to the trusted Build Tools directory). Python 3, Bash and coreutils are required. No emulator, Android Studio or Gradle is needed locally.

Create a preview-only key **outside** the repository; never upload it to GitHub or store it in Actions Secrets. Use an encrypted backup and keep the password separately in a password manager.

```sh
umask 077
mkdir -p ~/.keystores
chmod 700 ~/.keystores
keytool -genkeypair -keystore ~/.keystores/naikan-preview.p12 \
  -storetype PKCS12 -alias preview -keyalg RSA -keysize 2048 \
  -validity 3650 -dname 'CN=Naikan Preview Only'
chmod 600 ~/.keystores/naikan-preview.p12
```

## Sign locally

From a trusted, reviewed checkout, pass the extracted artifact directory and full commit SHA independently verified from the workflow run:

```sh
bash scripts/sign-apk.sh ~/Downloads/naikan-unsigned-arm64-123 <reviewed-full-commit-sha>
```

The script verifies SHA-256, source commit, unsigned structure and preview package, asks for confirmation, aligns the APK, prompts for the local key password, signs and verifies the result using Android Build Tools. It produces `naikan-preview.apk` beside the original unsigned APK. Transfer only the signed APK to the Android device. Retain the same key to update in place; changing keys requires uninstalling and loses app data. Never reuse a production signing key for this preview.

**Security:** CI compromise can still result in a malicious APK, even without access to the key. Independently verify provenance/review inputs before signing; a malicious CI can change its own checksum and source-commit file. Do not enter real private credentials or use personal data before security acceptance. No secrets, private keys or signing passwords are configured in Actions. No production distribution or native acceptance is implied. Artifacts expire after seven days.

References: https://developer.android.com/tools/apksigner and https://developer.android.com/tools/zipalign.
