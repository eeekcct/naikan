# Android network loopback fixture (historical)

Host-only regression: `bash scripts/android-network-fixture/test-host.sh` builds and tests the pinned JVM transport with loopback and synthetic data; it does not build an APK.

The original standalone APK lane below is retired from the Draft. Its scripts and workflow are preserved in the preceding Draft revision (`059a77269640eb02feefb0b1412780f55a2f05aeddf73402e3475690579d1cc4`) for evidence only; do not dispatch or install it as the current candidate.

This probe compiles Naikan’s production `BoundedNetwork.kt` and `BridgeExchanges.kt` into one **test-only APK**. Its instrumentation targets its own package (`org.naikan.networkfixture`); there is no companion app APK, launcher, Expo/Metro bundle, credential store, or GitHub connection. It needs an authorized ADB session, not an app login or a configured PIN, pattern, or password. TLS peers bind to `127.0.0.1`, trust a freshly generated test certificate, and use no external DNS or account data.

## Build (Linux)

With JDK 17, `curl`, `sha256sum`, Android SDK command-line tools, and accepted SDK licenses:

```sh
sdkmanager 'platforms;android-33' 'build-tools;35.0.0'
bash scripts/android-network-fixture/build.sh /path/to/new-output-directory
```

The output directory must not already exist. The script checks the pinned compiler/test jars, runs the **host JVM** transport, mailbox, and loopback suite, creates and signs the APK with a throwaway key, and checks the packaged runner, target, signature, and DEX. The manually dispatched **Android network fixture** workflow runs the same script and uploads only `network-fixture.apk`. Neither build runs the device tests. The native validation app and workflow in `android-validation.md` are separate.

## Run (authorized device operator only; Android 8.0 / API 26 or later)

Compare the APK SHA-256 with the output of the same build. Select the device explicitly and keep the device serial and raw output local. The commands below use Bash; substitute your approved serial and APK path.

```sh
adb devices -l
adb -s "$DEVICE" install -t /path/to/network-fixture.apk
adb -s "$DEVICE" shell pm path org.naikan.networkfixture
adb -s "$DEVICE" shell pm list instrumentation org.naikan.networkfixture
adb -s "$DEVICE" shell am instrument -w -r \
  org.naikan.networkfixture/expo.modules.naikannetwork.NetworkFixtureInstrumentation
```

Stop if the install fails or the listed target is not `org.naikan.networkfixture`. Rebuilds use a different signer; do not remove a previous install without the operator’s approval, and never remove the ordinary Naikan app. A passing run must print **all** of:

- `NAIKAN_NETWORK_FIXTURE runtime=ART tests=4 failures=0 ignored=0`
- `NAIKAN_NETWORK_LOOPBACK bytes=10485743 pulls=… elapsed_ms=…` (positive pull count and elapsed time)
- `NAIKAN_NETWORK_FIXTURE PASS` and `INSTRUMENTATION_CODE: -1`

Do not infer a pass from ADB’s exit status alone. Record the tested commit, Android API, and the synthetic count and elapsed time. On Android, the four tests cover declared oversize refusal, exact-cap close-delimited completion and one-byte overflow refusal, cancellation of an in-flight body pull and connection release, and a byte-for-byte near-10 MiB transfer through the Kotlin mailbox under its normal deadline.

The elapsed time includes loopback TLS, client pull, Kotlin hex conversion, mailbox polling, and payload validation. It **does not** measure radio/WAN speed, received wire bytes, peak memory, temporary-storage behavior, Expo/JNI or Hermes conversions and renderer lifecycle. The local server holds synthetic fixture bytes in-process; do not infer a client memory bound from its process RSS. Report this as Android transport/mailbox evidence only, separate from host JVM tests, signed-app behavior, and full `NET-01`/live acceptance in `first-release.md`. It does not change live GitHub dispatch.
