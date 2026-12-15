# Naikan v0.1.0 release acceptance

This checklist defines release requirements, not a production-readiness declaration. Keep Naikan a read-only, protocol-driven viewer. Other devices and distribution channels require separate acceptance.

| Gate | Acceptance criteria |
| --- | --- |
| R1 Android preview | Verify source provenance, unsigned standalone ARM64 APK, checksum, local signer and update continuity, and physical-device installation and launch. Follow the [Android preview instructions](android-preview.md). |
| R2 Repository access | Check one authorized list, lock on private rows only, and spoken labels. Both visibilities require current authorization and a pinned snapshot. Verify refresh, retry, cancellation, resource limits and explicit failure states. |
| R3 Session isolation | Verify selected-repository read-only access, secure credential storage, offline resume, expiry during sleep, logout and closure on denied reads. Keep all repository content session-only and prevent stale operations from reopening it. |
| R4 Brain management | Verify repository switching, session and identity isolation, and the documented lifetime of settings and reading progress. |
| R5 Storage | Check backup exclusions and unintended persistence. No repository may open offline. On upgrade verify that legacy copies never open and that confirmed cleanup removes old registrations and all snapshot slots. Check cancellation, failure and retry without changing credentials. |
| R6 Reader contract | Verify search, bookshelf and chapter navigation, Markdown, maps, timeline, taxonomy and chart views; distinguish malformed, unsupported and empty content. |
| R7 Media | Verify explicit previews of declared supported media, bounded decoding, and a safe fallback. |
| R8 UI | Verify supported languages, light and dark modes, orientation changes, accessibility, and readable diagnostics. See the [Android capture and resume policy](android-recents-retest.md). |
| R9 Release | Complete security and physical-device acceptance, verify the signing and update path, and obtain separate distribution approval. |

Use synthetic data for acceptance. Keep device details, test repository identities, diagnostics, screenshots and run-by-run records outside the public repository. CI success does not replace physical-device acceptance, and a preview-signed APK is not a production release.
