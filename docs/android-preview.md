# Android preview (not a release)

This workflow is for physical-device acceptance using the current Expo SDK 58 application. It uses Expo Continuous Native Generation, locked dependencies, JDK 17 and Gradle on a standard GitHub-hosted Linux runner. No EAS account, production key, private repository token or additional paid runner is required by the workflow.

## Build
1. Merge the reviewed workflow into the default branch before dispatch.
2. Open Actions > Android preview APK > Run workflow on main. Select main and run the workflow. It checks out the commit selected by GitHub for that run; the artifact records the source commit. Other branches are not built.
3. On successful completion download the `naikan-preview-arm64-<run-id>` artifact ZIP and extract `naikan-preview.apk`. The artifact also contains the source commit, SHA256SUMS, manifest badging and certificate verification output.
4. Check SHA-256 against SHA256SUMS, then install the extracted APK on an ARM64 Android test device (Android 7+ is the SDK minimum; actual device compatibility must be tested).
5. Record evidence in the acceptance checklist without credentials or personal data.

This is a release-mode JavaScript bundle with a **disposable preview signing certificate** and package `io.github.eeekcct.naikan.preview`, not the production package. It does not need Metro, Expo Go, a PC at runtime or an emulator. It is not uploaded to GitHub Releases or a store. Every build has a new certificate; uninstalling an earlier preview may be necessary, which deletes its app data. Use only synthetic or explicitly approved public test data. Do not enter private credentials in a preview. The workflow uses Gradle and standard Android SDK tools for signing, signature verification and package identification, not a custom verifier. A successful build proves neither launch success nor native transport behavior.

Only explicit dispatch triggers the native build; pushes and PRs retain the lightweight existing CI. The APK artifact is retained for seven days, no signing keys are uploaded, and no production distribution is performed. Standard runner billing depends on repository/account configuration; do not enable larger or paid runners without approval.

## Local tooling references
- [Expo SDK 58](https://docs.expo.dev/versions/v58.0.0/)
- [Expo app configuration](https://docs.expo.dev/versions/v58.0.0/config/app/)
- [Local release builds](https://docs.expo.dev/guides/local-app-production/)
- [SDK 58 build environment](https://docs.expo.dev/build-reference/infrastructure/)
