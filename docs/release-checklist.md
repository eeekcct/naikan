# Naikan v0.1.0 release acceptance

Baseline: main 096492a; Brain Protocol 99d6410 (0.1.0-draft). This is a proposed Android-first release scope, not a production-readiness declaration. Keep Naikan a read-only, protocol-driven viewer. Other devices and distribution channels require separate acceptance.

| Gate | Deliverable and acceptance | Status |
| --- | --- | --- |
| R1 Android preview | Manual CI, isolated app ID, unsigned standalone ARM64 APK, checksum, local signing verification; install/launch on physical Android | Manual unsigned workflow candidate; local signing and native run/device pending |
| R2 Public source | Pin commit; inspect real synthetic public Brain, retry/cancel/refresh, safe resource limits and rate-limit handling; no unexpected network requests | Adapter implemented; device pending |
| R3 Private source | Selected-repository read-only authorization, credential lifecycle/SecureStore, fixed host, reject redirects, no token logging or forwarding, logout/revocation and removal; synthetic test account before real private data | Integrated Device Flow preview; Client ID/App registration and physical-device security acceptance pending |
| R4 Brain management | Register, restore, switch and remove multiple sources; settings survive restart; source/identity isolation | Public source registry implemented; Web sample persistence tested; native acceptance pending |
| R5 Storage/sync | Atomic authorized snapshot switch, verified unchanged shard/blob reuse, bounded cache and explicit stale/partial status, offline previously acquired content, clear cache; private cache encryption and revocation design before persistence | Memory-only cache; durable pending |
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
