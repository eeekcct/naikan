# Android reading restart fixture (historical)

The ordinary Bun suite retains the synthetic cold-process reader/failed-write tests; these are not Android acceptance.

The original standalone APK lane below is retired from the Draft. Its scripts and workflow are preserved in the preceding Draft revision (`059a77269640eb02feefb0b1412780f55a2f05aeddf73402e3475690579d1cc4`) for evidence only; do not dispatch or install it as the current candidate.

This is an offline, synthetic check supporting **READ-01**. It stages a separate app (`org.naikan.readingfixture`) with the existing bookshelf, book and reader routes, synthetic book data, and the `ReadingStore` / `ReadingPersistence` contracts. The only fixture-native code reads and replaces a bounded record in the fixture app’s `noBackupFilesDir`. A save returns success only after the replacement file is synced and published. The test is for **process restart**, not power loss, storage privacy certification, live GitHub, or signed release acceptance. The ordinary app is unchanged.

## Build locally, without a device

From the repository root on a Linux amd64 Android build host: Bun 1.4.5, Node 26.12.1, JDK 17, Android SDK (`ANDROID_HOME`), accepted licenses, `platforms;android-37.0`, `build-tools;37.0.0`, `ndk;27.1.12297006`, and `unzip`. No app credentials, EAS, or GitHub access are required. The toolchain may fetch pinned dependencies. Run:

```sh
bun test tests/android-reading-fixture.test.ts
work=$(mktemp -d)
bash scripts/android-reading-fixture/build.sh "$work/app"
```

The build checks the package, arm64 ABI, absence of Internet permission, embedded JS bundle, and APK signature. Keep the emitted SHA-256 with the artifact at `$work/app/android/app/build/outputs/apk/release/app-release.apk`. The generated release variant uses a local test signature; it is not distributable. For staging only use `bun scripts/android-reading-fixture/stage.mjs "$work/app"` with a fresh output directory. Do not run Expo prebuild directly in the ordinary checkout for this fixture.

## Device operator: force-stop and resume

Use an authorized ARM64 device. Verify the APK checksum and confirm that `org.naikan.readingfixture` is not already installed. Do not uninstall or clear an existing install without permission. Substitute the approved serial and APK path:

```sh
PKG=org.naikan.readingfixture
adb -s "$DEVICE" install "$APK"
adb -s "$DEVICE" shell pm path "$PKG"
adb -s "$DEVICE" shell am start -W -n "$PKG/.MainActivity"
```

1. Check the **Naikan Reading Fixture** home shows `On disk: no saved position`. Open **本棚**. The fiction shelf must not have a resume card yet.
2. Tap **潮の標本** → **改訂版** → **朝の汽笛** (chapter 2). Confirm the reader says **改訂版**, not **初版**; those editions share this chapter’s title. In **文字サイズ**, tap **文字を大きく** three times (19 → 30) and **完了** so the paragraph is easy to align.
3. Scroll until the paragraph starting **汽笛が聞こえたとき、最初に動いたのは海鳥だった。** is the first paragraph at the top of the scroll viewport, under the reader controls. Do not stop on the preceding **遠くの汽笛** heading or following **帰りの船に乗る前に** paragraph. Tap **位置を保存** and confirm it changes to **位置を保存済み**. Leave the reader open; do not navigate away, relaunch via a saved deep link, or clear app data.

```sh
adb -s "$DEVICE" shell am force-stop "$PKG"
adb -s "$DEVICE" shell am start -W -n "$PKG/.MainActivity"
```

4. Before opening anything, the cold home must display `On disk: lighthouse / revised / tide / tide-2`. This checks the stored tuple independently of the reader’s scroll position. Under **本棚** the fiction resume card must say **改訂版 · 朝の汽笛**.
5. Tap **潮の標本を続きから読む**. Without scrolling, verify that the paragraph beginning **汽笛が聞こえたとき、最初に動いたのは海鳥だった。** is positioned directly under the reader controls; the chapter title and preceding heading should be above the viewport. A missing-position notice, merely finding that paragraph further down, or a correct stored tuple with the wrong scroll landing is a failure. After checking the landing, open **目次**: confirm **改訂版** and the selected chapter **朝の汽笛**. Record both the persisted tuple and the rendered landing.

Report assembly, install, launch, force-stop, stored tuple, and reader landing separately. A host child-process test or a Metro export is not a device pass, and a device pass here does not establish live authorization, private reading, logout or revocation.