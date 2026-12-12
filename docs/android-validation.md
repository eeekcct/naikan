# Android native validation — standalone test APK

## What this validates

This APK builds the unchanged Android composition root (`src/application/root.android.tsx`), not the synthetic web/Android preview or `DemoProvider`. It bundles JavaScript and runs without Metro, Expo Go, EAS, or a production signing key. Live GitHub access intentionally stays disabled; Android opens the fail-closed connection screen. An install and a visible fail-closed screen establish Android launch and native UI behavior only; they do not establish login, repository access, secure storage, reading persistence, or release readiness.

## Build and download

1. The ordinary **Android candidate APK** workflow is on Draft #1 (`feat/first-release`), not an alternate branch. An authorized fast-forward from the pinned predecessor triggers one first attempt only when the separately reviewed commit, tree and permission set have been supplied. Do not dispatch the old workflow or rerun the same input.
2. For the exact run, verify the Draft commit, tree and successful signing, then download `naikan-android-candidate-<run-id>` within one day. It contains only `naikan.apk`. Compare its SHA-256, signing-certificate SHA-256 and package to the matching run.
3. The verified APK uses the product package `io.github.eeekcct.naikan` and is test-only. No app credentials or release signing material are used or uploaded. Each authorized validation build signs with a disposable certificate. Never install when this package is already present, and do not uninstall an existing copy without separate authorization.

## Install, launch, verify (PowerShell, ARM64 device)

Use a dedicated test device with USB debugging enabled, unlocked, and authorized for this computer. Install Android Platform-Tools first. Run from the directory containing the extracted APK. Device identifiers and command output stay local.

```powershell
$Apk = '.\naikan.apk'
$Package = 'io.github.eeekcct.naikan'
$Expected = (Read-Host 'APK SHA-256 from the matching Actions run').Trim()
if ($Expected -notmatch '^[a-fA-F0-9]{64}$' -or (Get-FileHash -LiteralPath $Apk -Algorithm SHA256).Hash -ne $Expected) {
    throw 'APK does not match the Actions run.'
}
adb devices -l
if ($LASTEXITCODE -ne 0) { throw 'Cannot list devices.' }
$Device = Read-Host 'Serial of the intended authorized test device'
if (-not $Device) { throw 'Select a device first.' }
$State = adb -s $Device get-state
if ($LASTEXITCODE -ne 0 -or $State -ne 'device') { throw 'Device is not online and authorized.' }
$Abis = adb -s $Device shell getprop ro.product.cpu.abilist
if ($LASTEXITCODE -ne 0 -or ([string]$Abis).Trim().Split(',') -notcontains 'arm64-v8a') {
    throw 'This APK requires arm64-v8a.'
}
$Existing = adb -s $Device shell pm list packages $Package
if ($LASTEXITCODE -ne 0) { throw 'Cannot check for an existing validation install.' }
if ($Existing -contains "package:$Package") { throw 'Validation app already installed. See cleanup below.' }

adb -s $Device install -t $Apk
if ($LASTEXITCODE -ne 0) { throw 'APK install failed.' }
$Installed = adb -s $Device shell pm path $Package
if ($LASTEXITCODE -ne 0 -or -not ($Installed -match '^package:')) { throw 'Expected package not installed.' }
$Resolved = adb -s $Device shell cmd package resolve-activity --brief -a android.intent.action.MAIN -c android.intent.category.LAUNCHER $Package
if ($LASTEXITCODE -ne 0) { throw 'Cannot resolve the launcher activity.' }
$Activity = ([string]($Resolved | Select-Object -Last 1)).Trim()
if (-not $Activity.StartsWith("$Package/")) { throw 'Unexpected launcher activity.' }
adb -s $Device shell am start -W -n $Activity
if ($LASTEXITCODE -ne 0) { throw 'Launch command failed.' }
```

- Inspect the unlocked phone itself. The app should render the native connection screen and show **このビルドでは GitHub 接続が無効です** (GitHub connection is disabled in this build). No user-code flow, fixture repository listing, or private content should appear. Treat a blank or crashed screen as a failure even if ADB exits successfully.
- Force-stop and launch again: `adb -s $Device shell am force-stop $Package`, then `adb -s $Device shell am start -W -n $Activity`. Confirm the same disabled state. This checks cold relaunch, not persistence of a connected session.
- Report commit, build, install, launch, disabled UI, and cold relaunch as separate pass/fail checks. Don't share raw logs, screenshots containing identifiers, device serials, user codes, account details, or repository data.

### Cleanup and next gate

If there is an older validation install, stop before replacing it. Only with explicit approval to erase that test app's state, run `adb -s $Device uninstall $Package` and check `adb -s $Device shell pm list packages $Package` no longer lists it. Never uninstall the ordinary app or clear its data.

After verified native transport, storage and lifecycle ports are available, validate separately on an authorized device with a test GitHub App and selected repositories containing only synthetic data: Device Flow, selected-only access, read and resume after restart, logout and denial after revocation. The redirect/body-limit, backup and storage checks in `docs/first-release.md` remain separate gates. Do not add live inputs to this workflow or publish the APK as a release.

For host-only transport checks and historical evidence, see the [network loopback fixture](android-network-fixture.md).
