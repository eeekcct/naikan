# Local Android fixture APK

This branch builds a standalone, synthetic preview (`app.naikan.fixture`). It never mounts the GitHub client. It is not a distribution build. Building and installing it locally needs neither GitHub Actions nor EAS.

## Docker Desktop (Windows, Linux containers)

Run from this fixture branch. The Linux builder is amd64; the exported APK is arm64-v8a. Review the Android SDK licenses before setting the opt-in argument. No GitHub Actions, EAS, or credential files are used.

```powershell
docker buildx build --platform linux/amd64 --build-arg ACCEPT_ANDROID_SDK_LICENSES=1 --file Dockerfile.android --target apk --output type=local,dest=out .
$adb = Join-Path $env:ANDROID_HOME 'platform-tools\adb.exe'
& $adb install -r .\out\naikan-fixture.apk
& $adb shell am start -W -n app.naikan.fixture/.MainActivity
```

If SDK tools are not installed on Windows, only standalone platform-tools (ADB) are needed to install the APK. The container supplies the JDK, SDK and NDK; it does not access USB. This target is always synthetic; testing private GitHub access requires a separate validated native target.

## Direct SDK build (fallback)

On a Windows x64 development PC, install Node.js, Bun, JDK 17 and Android Studio with its Android SDK. Set `JAVA_HOME` to the JDK, put its `bin` on `PATH`, and set `ANDROID_HOME` to your SDK path. In Android Studio SDK Manager install Android SDK Platform-Tools, command-line tools, and accept the SDK licenses. The first Gradle build resolves the SDK packages from the generated project and requires network access. The APK targets an arm64-v8a Android device, irrespective of the PC architecture.

From a clean checkout of this branch, in PowerShell:

```powershell
$env:ANDROID_HOME = "$env:LOCALAPPDATA\Android\Sdk" # adjust if installed elsewhere
java -version
bun install --frozen-lockfile
bun scripts/build-android-preview.mjs
```

The script requires a fresh worktree with no `android/` directory, so it cannot overwrite manual native changes. If a build fails after prebuild, fix the issue and run the Gradle command directly from the generated `android/` directory (`.\gradlew.bat :app:assembleRelease -PreactNativeArchitectures=arm64-v8a --no-daemon --max-workers=2`).

To install on an authorized USB-connected device:

```powershell
$adb = Join-Path $env:ANDROID_HOME 'platform-tools\adb.exe'
& $adb devices
& $adb install -r .\android\app\build\outputs\apk\release\app-release.apk
& $adb shell am start -W -n app.naikan.fixture/.MainActivity
```

The build uses the generated local debug signing key, even though the bundle uses the release variant for standalone startup. If Android refuses an update due to signature mismatch with an earlier APK, do not uninstall automatically: uninstalling the fixture resets its app data. This procedure does not touch a separately installed production application.
