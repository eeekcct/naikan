# Android Expo receive-boundary fixture (NET-01 candidate)

**Not release acceptance.** The `1dfa9dd` synthetic self-instrumenting APK on Android 13 / API 33 reported ART 4 tests, 0 failures, 0 ignored, `PASS` and instrumentation code `-1`. Its loopback sample reported 10,485,743 bytes in 1,280 pulls (2,651 ms). That is evidence for the native transport/mailbox only. Neither that timing nor the separate offline Hermes speed probe is a prerequisite or speed SLA here.

## What this adds

A separate test app, `org.naikan.exponetworkfixture`, runs the shipping `GitHubTransport`, JS adapter and polling/decoder, Expo SDK 58 synchronous JNI delivery, Hermes, the pinned OkHttp boundary, and the shipping Kotlin mailbox. Staging copies only allowlisted files, adds a read counter at the native source-read site, and registers a fixture-only module with the same synchronous bridge signatures. Unlike the shipping module, it supplies one fixed `127.0.0.1:18765` route per selected case. The test module discards all JS headers and request data; the peer refuses requests with other headers/targets. It sends no authorization, never enables the shipping gate, and does not use `expo/fetch` or a shipping GitHub URL on the wire. Release wiring, TLS-provider compatibility, and app composition are out of scope. The host peer is a separate process, so generating test data does not enter the Android client memory measurement.

| Case | Minimum observations |
|---|---|
| `below`, `exact` | 65,535-byte declared and 65,536-byte close-delimited bodies respectively; exact ordered bytes delivered and published, then EOF and release. |
| `declared` | Valid 65,537-byte declared body at a 65,536-byte cap; `limit`, zero native body reads, zero JS bytes and zero publication. |
| `overflow` | Valid 65,537-byte close-delimited body at the same cap; `limit`, native sees cap plus one, the overflow chunk does not cross to JS, no publication. |
| `cancel`, `recover` | Peer sends 512 of the declared bytes, then waits. The fixture aborts only after JS has received the prefix and the next native source read is pending. Require a correct prefix, `cancelled`, failed native read, released connection, zero published bytes, peer EOF/reset rather than its timeout, then a fresh successful request. |
| `text-size`, `raw-ceiling` | Ordinary identity bodies of 2 MiB and 10 MiB, at their exact caps, to sample memory at larger payloads. These are transport bytes, not a Markdown or image parser test. The normal 15-second implementation deadline is unchanged; if it censors a sample, report a timeout/unmeasured ceiling, not a throughput judgement or pass. |

For each case record native body-source bytes, bytes delivered to JS, bytes published by the complete-body API, chunk maximum, native read failures, and acquired/released connection counts. Native source counts are **not** TCP/wire bytes and exclude bytes retained below the read boundary in Okio or the kernel. Peer `sent` counts are not Android receipt evidence.

Record baseline, sampled maximum and final process PSS/RSS (KiB), Java used heap and native allocated heap (bytes) independently; the four maxima need not occur at the same time. The fixture samples at a nominal 25 ms delay, plus boundary checkpoints (including while the success payload is live). A sampled maximum can miss short allocations, and process RSS/PSS includes Hermes, Expo, allocator and other process overhead, not just the body. Keep each row and review baseline-to-peak deltas, final retention, sample counts and any unmeasured rungs on the intended low-memory Android target. `passed: true` does not impose or certify a memory budget. The source already accumulates JS chunks and then assembles a contiguous result; the report should not assume only one body-sized JS allocation. If sampling cannot resolve the allocation or retention question, obtain an independent allocation trace on the same fixture before signing off.

The app observes mutations in existing directories under its internal data root and available app-specific external files/cache roots, with start/end create-delete controls in the internal cache. A new child directory is observable as a parent mutation. It samples regular-file counts/lengths before, during and after the receive; it exports counters only. Require unchanged counts/bytes and zero non-control events. File events, incomplete controls, unreadable sample roots, or failures to settle are reasons to investigate, not to claim absence; this is not a syscall trace, a whole-device storage audit, or backup/storage acceptance.

## Host validation and build

From the reviewed commit use Node 26.12.1, Bun 1.4.5, Python 3 and a Linux x86-64 Android build host with JDK 17 and the SDK/NDK listed in [android-validation.md](android-validation.md) / the dedicated workflow. Accept licences on that host. No build tools or device settings are inferred from host lint or staging results.

```sh
bun --no-env-file install --frozen-lockfile
bun --no-env-file test tests/android-expo-network-fixture.test.ts
python3 -B -m unittest discover -s scripts/android-expo-network-fixture -v
bash scripts/android-expo-network-fixture/build.sh /path/to/new-app-dir
```

The build requires a new destination and reports the digest of the signed test APK at `android/app/build/outputs/apk/release/app-release.apk` inside it. The dedicated CI verifies packaging, without uploading the APK or running a device. The test/debug signing used by prebuild is not a distribution signer.

## Device run (only by an explicitly authorized operator)

Compare the local APK digest and `org.naikan.exponetworkfixture` identity; never replace the regular Naikan app. Keep other apps and network activity out of the sample. Do not change the device lock or connect a GitHub account. Port `18765` must be unused on both sides; don't overwrite another reverse mapping. With Python 3 start the isolated peer on the same machine as the **local** ADB server:

```powershell
py -3 -B scripts/android-expo-network-fixture/peer.py
```

Wait for `NAIKAN_EXPO_PEER READY`. In a different PowerShell, after selecting the authorized device and verifying that there is no existing test-app install requiring a signing decision:

```powershell
adb -s $Device reverse --list
adb -s $Device reverse --no-rebind tcp:18765 tcp:18765
adb -s $Device install $Apk
adb -s $Device shell pm path org.naikan.exponetworkfixture
adb -s $Device shell getprop ro.build.version.sdk
```

Stop at any failed command or identity mismatch. Open **Naikan Expo Network Fixture** manually, keep it in the foreground, and tap **Run NET-01 loopback**. Collect only the synthetic result JSON and peer scalar rows; require every planned case, `runtime: Hermes`, all expected outcomes, peer `COMPLETE`, and peer `cancel.closed: true`. For a repeat, start a fresh peer and a fresh fixture app process. Clean up only the reverse mapping this run created: `adb -s $Device reverse --remove tcp:18765`. Keep the device serial, raw logs and local environment details out of shared evidence.

**Still open after this fixture:** an authorized Android run and review of its actual memory/temp evidence; signed release-path equivalence; compatibility and permitted evidence for refused encodings and redirect destinations in the adopted app path. This candidate intentionally serves neither redirects nor compressed, malformed, or misleadingly framed input. It does not grant permission to reproduce attacks, perform live GitHub authorization, or distribute anything.
