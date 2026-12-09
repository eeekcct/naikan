# Android Expo/Hermes mailbox fixture

This is a separate offline app (`org.naikan.hermesfixture`), not the Naikan validation or release app. A fixture-only Expo module generates **10,485,743 bytes** (10 MiB minus 17) one chunk at a time in-process. The app uses the shipping Kotlin `BridgeExchanges` mailbox, Expo synchronous nullable JNI `take`, and the unchanged JS `createAndroidGitHubBackend` polling/acknowledgment and hex-to-`Uint8Array` conversion. There is no socket, provider, credential input, or private data. The fixture module is not in the ordinary app’s autolinking root; its staged build has no shipping native GitHub module, connection UI, or SecureStore module. The fixture config removes Android’s `INTERNET` permission.

## Build the bundled fixture APK

Use a compatible Android build host (Linux x86-64 with JDK 17, Node 26.12.1 and Bun 1.4.5); install the SDK and NDK listed in `android-validation.md` and accept SDK licenses. Build dependencies may need downloading; the installed fixture requires neither Metro nor network access. From the Naikan checkout:

```sh
fixture=/path/to/new-fixture-project
bash scripts/android-network-fixture/build.sh --hermes-host-tests
bash scripts/android-hermes-fixture/prepare.sh "$fixture"
cd "$fixture"
export EXPO_NO_TELEMETRY=1 EXPO_NO_DOTENV=1
bun --no-env-file install --frozen-lockfile
bun x --no-install expo prebuild --platform android --no-install
cd android
./gradlew :app:assembleRelease \
  -PreactNativeArchitectures=arm64-v8a --no-daemon --max-workers=2
```

Staging copies only allowlisted regular files from the checkout; it ignores extra files and rejects symlinks in required source paths. The fixture uses prebuild’s test/debug signing configuration, not a distribution key. Before handoff, verify `app/build/outputs/apk/release/app-release.apk` with Build Tools `apksigner verify`; check `aapt dump badging` for `org.naikan.hermesfixture` and `aapt dump permissions` for **no** `android.permission.INTERNET`. The APK must contain `lib/arm64-v8a/libhermesvm.so` and a nonempty bytecode bundle (`assets/index.android.bundle`, first eight bytes `c6 1f bc 03 c1 03 19 1f`). This is packaging evidence, not an on-device run.

## Measure on the device (authorized operator only)

Install the separate verified APK without replacing the ordinary app. Start it without Metro or a network connection, keep it in the foreground, and tap **Run near-limit transfer**. Save the source commit, Android API, one first-run result, and at least three subsequent foreground results; keep each sample and label the first rather than averaging it into warm runs. If a prior fixture APK has a different signer, stop instead of uninstalling without approval.

- Require `NAIKAN_HERMES_FIXTURE PASS`, `runtime: "Hermes"`, positive `elapsed_ms`, `bytes: 10485743`, `chunks: 1280`, `starts: 1282` (headers + data + EOF), and `takes - pending = starts`. PASS requires an exact header, sizes, ordered byte pattern and EOF. Every chunk, including the short tail, begins with its absolute zero-based ordinal encoded in two little-endian bytes. Count every `take`, including empty polls. The elapsed time is JS monotonic time from before `open` through EOF, including native byte generation, mailbox scheduling, JNI conversion, poll waits, JS decoding and the byte verification loop. It is not isolated JNI or decoding time.
- The fixture mailbox uses a **60-second** deadline so a slow run can still report throughput. `withinReleaseTimeReference` compares measured elapsed time to the unchanged shipping **15-second** timeout; it does not prove the shipping deadline would be met. Leaving the active app state or losing Android window focus during a run aborts it and reports `NAIKAN_HERMES_FIXTURE INTERRUPTED` without timing or counts. Returning does not resume that sample. Do not report interrupted runs or failures, including timeouts, as throughput samples.

This complements the standalone [ART loopback fixture](android-network-fixture.md). It gives no TLS/HTTP, provider compatibility, WAN, wire-byte, temporary-storage, or peak-memory evidence. It does not establish `NET-01`, authorize live GitHub access, or assess signed distribution. Host JVM and Bun tests cover the producer/mailbox and the JS measurement separately; only a device run exercises them together across Expo/JNI on Hermes.
