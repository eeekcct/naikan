# Android native validation — standalone test APK

## What this validates

This APK builds the unchanged Android composition root (`src/application/root.native.tsx`), not the synthetic web/Android preview or `DemoProvider`. It bundles JavaScript and runs without Metro, Expo Go, EAS, or a production signing key. Live GitHub access intentionally stays disabled: the native root does not yet supply verified runtime ports. An install and a visible fail-closed screen establish Android launch and native UI behavior only; they do not establish login, repository access, secure storage, reading persistence, or release readiness.

## Build and download

1. The authorized operator pushes the reviewed commit to the dedicated `ci/android-native-validation` branch. Only pushes to that branch trigger **Android native validation APK**; don't merge into the default branch or rely on manual dispatch for a branch-only workflow.
2. In Actions, verify the run built the intended commit and succeeded. Download and extract `android-native-validation-apk` from that run within one day. The only uploaded file is `app-release.apk`; compare its SHA-256 with the digest printed by the assembly step.
3. The runner checks the embedded Android bundle, the synthetic package `com.example.androidvalidation`, and the APK signature against a newly generated debug certificate. No app credentials or release signing material are needed. The signing key is deleted on the runner and not uploaded. Each new run signs with a different key, so existing installs won't accept it as an in-place upgrade.

## Install, launch, verify (PowerShell, ARM64 device)

Use a dedicated test device with USB debugging enabled, unlocked, and authorized for this computer. Install Android Platform-Tools first. Run from the directory containing the extracted APK. Device identifiers and command output stay local.

```powershell
$Apk = '.\app-release.apk'
$Package = 'com.example.androidvalidation'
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

adb -s $Device install $Apk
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

- Inspect the unlocked phone itself. The app should render its native home; open connection settings and look for **このビルドでは GitHub 接続が無効です** (GitHub connection is disabled in this build). No user-code flow, fixture repository listing, or private content should appear. Treat a blank or crashed screen as a failure even if ADB exits successfully.
- Force-stop and launch again: `adb -s $Device shell am force-stop $Package`, then `adb -s $Device shell am start -W -n $Activity`. Confirm the same disabled state. This checks cold relaunch, not persistence of a connected session.
- Report commit, build, install, launch, disabled UI, and cold relaunch as separate pass/fail checks. Don't share raw logs, screenshots containing identifiers, device serials, user codes, account details, or repository data.

### Cleanup and next gate

If there is an older validation install, stop before replacing it. Only with explicit approval to erase that test app's state, run `adb -s $Device uninstall $Package` and check `adb -s $Device shell pm list packages $Package` no longer lists it. Never uninstall the ordinary app or clear its data.

After verified native transport, storage and lifecycle ports are available, validate separately on an authorized device with a test GitHub App and selected repositories containing only synthetic data: Device Flow, selected-only access, read and resume after restart, logout and denial after revocation. The redirect/body-limit, backup and storage checks in `docs/first-release.md` remain separate gates. Do not add live inputs to this workflow or publish the APK as a release.

For a credential-free Android transport/mailbox check without installing this app, see the [network loopback fixture](android-network-fixture.md).
