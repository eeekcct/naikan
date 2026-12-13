# Naikan v0.1.0 release acceptance

Baseline: main 096492a; Brain Protocol 99d6410 (0.1.0-draft). This is a proposed Android-first release scope, not a production-readiness declaration. Keep Naikan a read-only, protocol-driven viewer. Other devices and distribution channels require separate acceptance.

| Gate | Deliverable and acceptance | Status |
| --- | --- | --- |
| R1 Android preview | Manual CI, isolated app ID, unsigned standalone ARM64 APK, checksum, local signing verification; install/launch on physical Android | Manual unsigned workflow candidate; local signing and native run/device pending |
| R2 Public source | Pin commit; inspect real synthetic public Brain, retry/cancel/refresh, safe resource limits and rate-limit handling; no unexpected network requests | Adapter implemented; device pending |
| R3 Private source | Selected-repository read-only authorization, credential lifecycle/SecureStore, fixed host, reject redirects, no token logging or forwarding, logout/revocation and removal; synthetic test account before real private data | Runtime Client ID and Device Flow implemented; user-owned App registration and physical-device security acceptance pending |
| R4 Brain management | Register, restore, switch and remove multiple sources; settings survive restart; source/identity isolation | Public source registry implemented; Web sample persistence tested; native acceptance pending |
| R5 Storage/sync | Atomic authorized snapshot switch, verified unchanged shard/blob reuse, bounded cache and explicit stale/partial status, offline previously acquired content, clear cache; private cache encryption and revocation design before persistence | Native public offline snapshots implemented; device acceptance, durable differential sync and private cache acceptance pending |
| R6 Reader contract | Core ID/search/list, entry points, taxonomy, projections, markdown, bookshelf, chapter resume, table/chart/rollup, timeline/tree, safe unsupported/invalid/partial states; compare protocol fixtures | Core implemented; timeline/tree and acceptance incomplete |
| R7 Media | Declared cover/image and gallery, lazy verified fetch, safe types and bounded decoding, fallback when absent or unsupported; route/map desired when real datasets need it | Pending |
| R8 UI | Japanese/English, light/dark, rotation, accessibility, touch/scroll, app icon and splash; readable errors | Japanese/English and monochrome branding candidate; device locale, launcher/splash and visual/accessibility checks pending |
| R9 Release | Security review, physical-device acceptance, stable production signing/update path, versioned APK/checksum/release notes, explicitly approved distribution | Pending |

## Implementation order
1. R1–R2: make testable builds before expanding native storage/authentication.
2. R3–R5: design source authorization and cache boundaries together, add source registration and persistent synchronization incrementally. SQLite and filesystem are candidates; credentials remain separate. No durable private content cache until protection and deletion are verified.
3. R6–R8: finish high-value rendering, compatibility and UI. Preserve chapter resume and existing navigation.
4. R9: validate the integrated candidate, including a user-authorized real Brain, then request distribution approval.

Graph layouts, 3D, audio/video, dedicated PDF renderer, full-text indexing, independent tab histories, configurable themes and automatic scroll tracking are deferred unless needed for initial acceptance. Unsupported views must remain explicit; do not require every protocol optional capability.

## Physical Android test record (R1–R2)
Record device model/Android version, commit, APK digest, test date and pass/fail with reproducible steps. Do not include real knowledge or secrets.

- [ ] Download, verify checksum, install and cold launch without Metro or Expo Go.
- [ ] Browse sample home, search, categories, grouped views, book/chapters, chart, metric.
- [ ] Save paragraph bookmark, close/force stop, reopen and resume; clear it; verify source isolation.
- [ ] Change tab settings, restart, switch sample and return.
- [ ] Rotate portrait/landscape, dark mode, back navigation and accessibility.
- [ ] Connect approved public synthetic Brain, verify pinned snapshot and lazy reads; refresh after update.
- [ ] Cancel connection, disconnect network, handle rate limits, invalid/missing manifests, corrupt index and oversized input without displaying misleading zero/empty results.
- [ ] Confirm no crashes, unwanted external requests or credentials in diagnostics.

No check is marked complete solely by CI. A locally preview-signed APK is not a production release. No signing key is stored in CI.

## Android acceptance record: main `4f0c4fc`

- Source: `4f0c4fcc08195344047bd76b71c659a3e3ea3bb1abf37cba88c51bd51d9f70b9`. [Brain reader CI](https://github.com/eeekcct/naikan/actions/runs/49085505924) passed. [Android preview APK](https://github.com/eeekcct/naikan/actions/runs/49086672245) is separate.
- The original Android run failed during Gradle configuration: AGP's decorated `setSigningConfig` has multiple overloads and Groovy could not resolve bare `null`. No artifact was uploaded. The repair explicitly invokes the public AGP DSL setter and retains the post-build unsigned checks. Manually testing a repair branch requires its reviewed full SHA; normal dispatch targets `main`.
- On December 13, 2026 UTC the [repair-branch Android run](https://github.com/eeekcct/naikan/actions/runs/49087468072) passed on `21240a6ca166030a925fc14207911ba09b38fee4a238b3e5cf9b168d52fd914a`. [Artifact 16665621594](https://github.com/eeekcct/naikan/actions/runs/49087468072/artifacts/16665621594) was retrieved and independently checked for the ZIP and APK digests, exact source commit, absence of signing metadata and `arm64-v8a` only. CI badging confirmed `io.github.eeekcct.naikan.preview`, versionCode `3`. APK SHA-256: `f1a06f944d4bf4e6f85cfa90e1550797976b7253daf11ffb65007d8b2643eb18`. Artifact expires `2026-12-20T08:44:49Z`. This result applies to that repair commit, not to the original main run or physical Android.
- This standard preview leaves PDF, independent tab stacks, private images and encrypted private cache disabled. No GitHub App Client ID was configured at dispatch; private sign-in is not part of this APK's acceptance. Test each experiment separately only after the basic checks; do not use real private data.
- The operator signs on their PC and performs all physical-device checks. Keep the preview key outside the checkout and CI. Follow [local signing](android-preview.md#sign-locally); verify the signed APK before installing. For a same-package update, check signer continuity and do not uninstall or clear data as a workaround.

### Physical Android smoke — partial

- On the ARM64 MT07 tablet (Android 13/API 33), installed the preview signed with a dedicated operator-authorized local key; the installed base APK SHA-256 matched `5513a1fcba7770d3788ebff6101986894c17a768dcf11751ae05572d996d5677`. Cold launch returned `Status: ok` in 1,024 ms; the Japanese home screen rendered.
- Bundled sample only: `Storage` returned two metadata matches. Body search ran and explicitly reported partial coverage (20/21). Books showed six works in two groups. Opened `An atlas of memory` → `First edition` → `Opening notes`; bookmarked the second paragraph, force-stopped the app, relaunched and resumed to the same chapter and saved paragraph. The landscape dark-mode reader screenshot showed the saved-position marker and body text without obvious clipping in that view. System theme and rotation settings were restored after testing.
- Example Android process PSS samples: 114,881 KiB after search, 138,034 KiB in the reader, 121,802 KiB in dark landscape. These are snapshots, not a stress test or upper bound. No public repository, private authentication, offline synchronization, media/map, or broader error/performance coverage is implied.

### Physical Android matrix — full acceptance still open

Record device model, Android version, APK digest, and a pass/fail/not available result per item. Use only synthetic data and omit device identifiers, credentials and private data from shared evidence.

- [ ] Cold launch without Metro; switch System/Japanese/English, light/dark, and portrait/landscape. Check readable messages, layout, touch targets, back and scroll behavior.
- [ ] Open known Brain Protocol fixtures, compare expected metadata and rendered content, and check explicit fallback for missing or unsupported capabilities. Connect to two synthetic public repositories; switch, restart, refresh a changed commit, and remove one without affecting the other.
- [ ] Search known metadata and body terms (including Japanese and no matches); verify scope and coverage labels. Save an explicit paragraph bookmark; force-stop and resume the same work, edition and chapter. Verify changed content does not silently reuse the old bookmark.
- [ ] Check a declared public cover/image, gallery, bookshelf, graph/relationships and map. Verify expected fixture geometry and missing/unsupported fallbacks; record which view types are actually available rather than treating an unsupported view as passed.
- [ ] Save a public offline snapshot, enable airplane mode and relaunch. Verify saved content opens and uncaptured content is identified. Reconnect, refresh a changed source and inspect reuse; distinguish in-memory differential refresh from durable sync. Check per-source deletion and clear-cache behavior separately, without losing unrelated preferences.
- [ ] Change language, home/tab settings and selected public source; verify persistence after force-stop. Check offline, cancellation/retry and malformed-source errors without showing misleading empty content. Sample Android PSS (`adb shell dumpsys meminfo io.github.eeekcct.naikan.preview`) at idle, after a repeatable browse/image/map cycle and after returning to idle; record readings and observed responsiveness, not a hard memory limit.
- [ ] Follow-up on an explicitly configured test build only: GitHub App installed on a synthetic repository with read-only access. Verify Device Flow consent and repository discovery, lack of access to an unselected repository, app logout and restart, and provider revocation on a separate authorized session. Check cached/private screens close and cannot reopen; no real private data before these checks and native transport/storage acceptance.

Open gates: physical install and every device row above; native transport/storage for private data; production signing and distribution. A verified unsigned APK does not close any of these gates.

### Revised native connection contract
All native repository opens require a user-configured GitHub App Client ID and Device Flow, including public repositories. No anonymous public entry or native sample before login. Check denied/uninstalled public repositories, selected-only access and visibility changes; recheck authorization online before opening any public offline copy. Existing synthetic Web checks remain independent. Previous native sample smoke evidence is historical and does not establish acceptance of the revised login flow.

## Android authorization preview — `b7b5f76`

- **Passed — build and update.** Main `b7b5f761fa421b2b666ff5a7d42e70c12e12294a20361f8d1e7d51dda7ff18a3`, [run 49093850068](https://github.com/eeekcct/naikan/actions/runs/49093850068), [unsigned artifact 16668460944](https://github.com/eeekcct/naikan/actions/runs/49093850068/artifacts/16668460944). Verified artifact provenance, ZIP/APK digests, unsigned structure and `arm64-v8a` only. No Client ID or signing key in Actions; experimental flags off. Package `io.github.eeekcct.naikan.preview`, versionCode 4, unsigned APK SHA-256 `0419aa57092d9633e65435722844ae7b650b0e17d1c9655d5e775017908b0d1b`. The previous dedicated preview signer matched the installed certificate. `adb install -r` updated versionCode 3 to 4 without uninstall or data clear; installed base matched signed SHA-256 `a793e7639bc319d65efcf5a7445202bbfb4dd442a9f9cf8039bd4ed49d169882`.
- **Passed — login screen and one unauthenticated link.** On Android 13/API 33 ARM64, cold launch after update took 1,063 ms and showed the Japanese login gate with no repository view. With no Client ID configured, dispatch `naikan-preview://object/synthetic-test`; the login gate stayed visible. Other routes and post-logout links are not covered by this check.
- **Passed — local Client ID configuration.** Enter and save an ASCII test ID without starting network sign-in; force-stop and relaunch to verify the exact value. Change it to another ASCII value, save and verify persistence after restart. Remove it, relaunch and confirm the blank field and setup prompt. A full-width numeral was rejected as invalid as expected; retrying with an ASCII letters-only suffix allowed the change. This does not test token erasure when changing a signed-in account. Login-screen PSS samples: 99,652 KiB after update and 112,176 KiB after configuration testing (point samples, not peaks).
- **Passed — live Device Flow and account restoration (one private fixture).** Saved the previously approved test App's public Client ID, started sign-in and verified that Naikan displayed a challenge. The operator completed GitHub consent. Naikan displayed one authorized private repository. After force-stop, a cold launch (911 ms) restored the authenticated selector and its one entry without another consent prompt. No public test repository was visible.
- **Failed — opening the authorized private fixture.** Tap the only private entry; the selector displays “GitHub connection closed. Select an authorized repository again.” No reader was shown. Reproduced after force-stop and confirmed the same result on reopening. PSS sampled after the first open attempt: 110,481 KiB. At this revision the source closes on any setup exception, and its close callback aborts before the caller can distinguish the underlying error; the screen does not identify the failing request or cause. No credentials, authorization code or fixture names recorded.
- **Remaining live authorization and browsing matrix.** Enter the public Client ID for an operator-controlled test App with Device Flow enabled, expiring user tokens and read-only Contents/Metadata. Install only on one synthetic public and one synthetic private Brain, and leave a third synthetic repository outside the selection as a negative control. Complete consent on the device. Verify the two expected entries, denial for the unselected repository, opening and switching the two Brains, authenticated restart, local logout, then separate GitHub revocation followed by reopen/refresh. After saving a public offline copy, check online authorized open, denied reopen after removing access, and cold offline startup without fallback. No real private data before acceptance.
- **Not run on this revision — authenticated regressions.** Search, bookshelf and reading position, dark mode/rotation, image/map rendering, offline and refresh/differential reuse, settings and memory/performance across reading need authorized synthetic fixtures. Durable differential sync is not inferred from refresh reuse. Test PDF, independent tab stacks, private images and private-cache encryption separately after standard acceptance. The private fixture open failure currently blocks reader regressions on that fixture.
