# Android Expo receive-boundary fixture (NET-01 candidate)

**Not release acceptance.** The `1dfa9dd` synthetic self-instrumenting APK on Android 13 / API 33 reported ART 4 tests, 0 failures, 0 ignored, `PASS` and instrumentation code `-1`. Its loopback sample reported 10,485,743 bytes in 1,280 pulls (2,651 ms). That is evidence for the native transport/mailbox only. Neither that timing nor the separate offline Hermes speed probe is a prerequisite or speed SLA here.

## What this adds

A separate test app, `org.naikan.exponetworkdiagnostic` (**Naikan NET-01 Diagnostic**), runs the shipping `GitHubTransport`, JS adapter and polling/decoder, Expo SDK 58 synchronous JNI delivery, Hermes, the pinned OkHttp boundary, and the shipping Kotlin mailbox. Its Android identity is different from the historical `org.naikan.exponetworkfixture` and the product app. Staging copies only allowlisted files, adds a read counter at the native source-read site, and registers a fixture-only module with the same synchronous bridge signatures. Unlike the shipping module, it supplies one fixed `127.0.0.1:18765` route per selected case. The test module discards all JS headers and request data; the peer refuses requests with other headers/targets. It sends no authorization, never enables the shipping gate, and does not use `expo/fetch` or a shipping GitHub URL on the wire. The format-only synthetic value used to exercise JS header validation is not a credential. Release wiring, TLS-provider compatibility, and app composition are out of scope. The host peer is a separate process, so generating test data does not enter the Android client memory measurement.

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

## First-launch storage attribution (diagnostic only)

Compare two independent first launches of the **same newly reviewed diagnostic APK**, on matched Android API/device conditions, each with fresh state for the isolated fixture only. A warm process or reused app data is not a first-launch control. Record the APK identity outside the app report. No device operation or re-run of an earlier APK is authorized here.

- Both arms use the same non-exported startup observer before the app's `Application.onCreate`, then close it before arming the next observer. Tap the chosen button promptly and at a comparable time in each arm; startup observation expires after 30 seconds. `startup` describes only the provider-to-button observation, including the start/end positive controls. It cannot see writes before the watches were registered, including work done while resolving the app directory roots.
- **Run no-network control**: isolate the device from external networking and do not start a peer or create a reverse mapping. This lane takes a second observation with no dispatch, after the start control and at least one second of foreground idle; native cannot arm a receive case in this process after choosing this lane. `noTransport` means all fixture native read/connection counters were zero; it does not measure system traffic. A clean observation is not a receive pass.
- **Run NET-01 loopback**: on another fresh launch, use the authorized loopback procedure below. The separate `startup` row must show `noTransport: true`. Like idle, `below` stays under observation for at least one second after the start control is ready; a slow exchange can extend the window, but the request deadline is unchanged. `cases` still contain the original read, connection, delivery, memory and aggregate storage evidence. The tripwire still stops at a failed case. A dirty startup can be compared with receive evidence but cannot yield overall `passed: true`. Offsetting category changes or missing category counters cannot pass even if the aggregate looks unchanged.

In each row, the only additional storage fields are elapsed `durationMs` and five fixed area labels (`internalCache`, `internalCode`, `internalOther`, `externalCache`, `externalFiles`) with event counts and sampled-peak/final deltas of file count and bytes from that row's baseline. Deltas can be negative at the final checkpoint. An event is grouped by the **watched directory**; for a new directory, its creation can be counted under the parent while later snapshots count files under the new area. Category peaks may occur at different times and must not be added to reconstruct the aggregate peak. Filesystem names, paths and contents are not recorded in evidence. Observer notifications are asynchronous and not writer identities or exact write times; compare window lengths and keep gaps/short-lived changes outside the sample as unobserved, not absent.

If the same area changes before dispatch or on the no-network lane, a receive is not necessary for that class of mutation; framework/OS bootstrap or delayed first-use work deserves review. If only the receive lane changes with valid controls, investigate fixture/transport-adjacent work and timing differences; that does not prove body persistence. Missing controls, unmatched first-launch state or timing, or changes that cannot be explained leave NET-01 open. Do not exclude a category or accept a write from this diagnostic alone.

## Host validation and build

From the reviewed commit use Node 26.12.1, Bun 1.4.5, Python 3 and a Linux x86-64 Android build host with JDK 17 and the SDK/NDK listed in [android-validation.md](android-validation.md) / the dedicated workflow. Accept licences on that host. No build tools or device settings are inferred from host lint or staging results.

```sh
bun --no-env-file install --frozen-lockfile
bun --no-env-file test tests/android-expo-network-fixture.test.ts
python3 -B -m unittest discover -s scripts/android-expo-network-fixture -v
bash scripts/android-expo-network-fixture/build.sh /path/to/new-app-dir
```

For a fast host-only check of the anonymous category arithmetic, with Kotlin/JVM 2.2 and JDK 17, run the following in a disposable checkout. It does not exercise Android observers or Expo JNI.

```sh
fixture=scripts/android-expo-network-fixture
kotlinc "$fixture/StorageAttributionHostTest.kt" \
  "$fixture/project/android/src/main/java/expo/modules/naikannetwork/StorageAttribution.kt" \
  -include-runtime -d storage-attribution-test.jar
java -jar storage-attribution-test.jar
```

The build requires a new destination and reports the digest of the signed test APK at `android/app/build/outputs/apk/release/app-release.apk` inside it. Dedicated push CI checks packaging and signature verification for API 33, then retains just this APK as `naikan-net01-storage-diagnostic-apk` for one day. It does not operate a device. This is synthetic CI evidence, not a distribution channel; test/debug signing is not a production signer. Stage a verified local APK and exact-head `peer.py` **before** QA; QA needs no GitHub connection or secrets.

## Device run (only by an explicitly authorized operator)

**Approval required for both environments and operations.** This document does not authorize any device action. Use two independently fresh, matched Android 13/API 33 ARM64 environments (same model/OS build, app-user class, external storage availability and background conditions). Use the same exact APK SHA-256 and signer in both, and verify no prior installation or retained/restored state of the **diagnostic** package across users (including retained/uninstalled package records, and no restore or migration). `allowBackup=false` is not evidence of a clean state. If freshness is uncertain or only one environment is available, stop. Do not update, open, delete or clear the historical fixture or product; do not reset devices/profiles or use `install-existing`. Force-stop, a warm process, or data/cache clear is not a fresh install. Emulation alone is not physical-device acceptance.

Before any install, match the run head, independently checked APK SHA-256/certificate, package, and API/ABI. Check the authorized device/explicit Android user and package absence using read-only checks (including `pm list packages -u` for all applicable users). Do not launch either app for preflight. Use only a reviewed streamed path; API 33 normally allows replacement, and its package manager disables it with `-R`. Confirm the selected platform-tools/server and target build pass `-R` to that parser (see [ADB streamed install source](https://android.googlesource.com/platform/packages/modules/adb/+/refs/heads/main/client/adb_install.cpp) and [Android 13 package-manager source](https://android.googlesource.com/platform/frameworks/base/+/android-13.0.0_r1/services/core/java/com/android/server/pm/PackageManagerShellCommand.java#3049)). This is an example for the operator only, after those checks succeed:

```powershell
adb -s $Device install --streaming --no-incremental -R --user $UserId $Apk
adb -s $Device shell pm path --user $UserId org.naikan.exponetworkdiagnostic
```

Stop on failure, timeout, conflict, unsupported flags or ambiguous replies; do not fall back to a bare install or retry after timeout. Require one `base.apk` only and independently hash those installed bytes against the verified APK before first launch. Never change lock settings or connect an account. Keep both devices isolated from external networks, and use the same agreed foreground conditions through each observation. No permissions beyond the approved procedure are to be granted.

1. **Offline arm (A):** no host peer running and no reverse mapping on port `18765`. Open **Naikan NET-01 Diagnostic** once and tap **Run no-network control** once. Require complete `startup` and `idle` rows, start/end controls and `noTransport: true` in both.
2. **Loopback arm (B):** another freshly installed environment with the same APK. Before first launch, check port `18765` is free on both sides, and use the reviewed checkout to start the peer on the same machine as the **local** ADB server. It binds only `127.0.0.1`:

```powershell
py -3 -B scripts/android-expo-network-fixture/peer.py
```

Wait for `NAIKAN_EXPO_PEER READY`. For arm B only, check absence of a conflicting mapping and create just the dedicated mapping without rebinding:

```powershell
adb -s $Device reverse --list
adb -s $Device reverse --no-rebind tcp:18765 tcp:18765
```

Open the diagnostic once and tap **Run NET-01 loopback** once. Require `startup.noTransport: true`; compare `below` only with the idle row, not subsequent cases. The app stops dispatching on a failed case. For a full ordinary suite result (not this two-arm comparison), all planned cases, `runtime: Hermes`, expected outcomes, peer `COMPLETE`, and `cancel.closed: true` are required. In arm B, remove only the mapping that was successfully created for this run (`adb -s $Device reverse --remove tcp:18765`), verify it is gone, and stop only the dedicated peer. Leave APKs and app data in place.

**Fixed comparison rules:** start a local stopwatch at launcher tap; select the arm button at 5 seconds (±0.5 s), without backgrounding or losing focus. If not ready in time or foreground is lost, stop; no repeat in the same state. Require matching watched-root availability/count and baseline file counts/bytes for each corresponding pair. Compare `startup` durations within 500 ms of one another; compare `idle` vs `below` durations within 250 ms of one another. These are diagnostic comparability tolerances, not release time limits. Stop or mark incomparable for missing controls/rows, route conflict, unmatched conditions/windows, or failed observations. Record dirty observations as dirty, never as a pass or a confirmed writer. Keep only the fixed anonymous result JSON, peer scalar rows, and aggregate timing/condition outcomes; no serials, raw logs, paths, filenames, account data or credentials. The old `below` result (one non-control event, +844,288 bytes, seven cases not run) is unchanged.

**Still open after this fixture:** an authorized Android run and review of its actual memory/temp evidence; signed release-path equivalence; compatibility and permitted evidence for refused encodings and redirect destinations in the adopted app path. This candidate intentionally serves neither redirects nor compressed, malformed, or misleadingly framed input. It does not grant permission to reproduce attacks, perform live GitHub authorization, or distribute anything.
