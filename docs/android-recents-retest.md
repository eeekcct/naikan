# Android capture policy and authorization-resume acceptance

Screenshots, screen recording and ordinary Android Overview/Recents previews are permitted. The application does not force FLAG_SECURE or disable Recents screenshots. The operating system or device administrator may impose separate restrictions. This applies regardless of Brain visibility.

The S09 capture/Recents concealment criterion is retired by design, not marked as a successful security test. Prior results remain historical. A Recents preview is not an authorization credential; reopening the actual app must still obey the authorization and session rules.

- Use synthetic data only. Confirm normal screenshot and recording functionality on a device that permits them.
- With an open reader, switch apps briefly and for several minutes. Test both online and offline with the same unexpired session. The paused Activity is covered. On return, the same Activity and observing runtime should resume at the same position without a checking screen. Neither idle reading nor returning should request the installation list.
- Verify that expiry during sleep, logout and repository switching prevent the old reader from returning. Repeated switches must never extend the original expiry.
- Revoke access while away. Previously loaded content may remain readable until expiry or the next denied request. Trigger an uncached read that returns 401, 403 or 404 and verify it closes the reader. Confirm that opening or refreshing still checks membership.
- Verify that Back, deep links, navigation and stale responses do not reopen an invalid session.
- Preserve backup/transfer exclusions, token storage and deletion checks, and private data non-persistence. Do not treat screenshots intentionally created by the user or OS-generated task previews as application-managed content caches.
- Check normal lifecycle, rotation and session isolation with both repository visibilities. Record unsupported devices or unavailable evidence as unverified.

Capture permission and Overview visibility are not release blockers. Authorization, credential handling, unintended application persistence and stability remain separate acceptance requirements.

## Activity recreation regression (S01)

A recreated Android Activity must not remain covered indefinitely. A retained repository session may reopen only after a local check of the retained session and expiry for the current native lifecycle epoch. If the JS root has lost its session, a laid-out safe connection root may recover the abandoned lease, including when the JS runtime is unchanged. A closed lease cannot issue a new authorization ticket. A stale gate from a different Activity cannot clear a current cover.

Use the same synthetic Brain and verify the actual candidate APK. Record process ID and Activity identity separately; rotation alone does not prove Activity recreation. On the test device, repeat the previously failing same-process / different-Activity case at least twice, normal background/resume, lock/unlock, network unavailable on resume, and cold process start. Include a revoked-repository contrast and reauthorization. The app must reach either the connection screen or a reader with a valid local session, without indefinitely blocking input. For recreated Activities, verify no prior content appears before the local check. Use normal screenshot/recording if permitted by the OS; Recents previews are not part of this criterion.

Native JVM tests exercise the lease policy and host tests exercise lifecycle revisions and superseded local tickets. Neither substitutes for the physical recreation regression.

## Large indexed Brain regression

The manifest still permits up to 10,000 object IDs with an index (32 without one). GitHub's non-recursive Trees response has no directory pagination; lazy canonical reads need the whole flat root objects/ listing once. Its response allowance is now 8 MiB, scoped to the tree SHA resolved from the pinned root. Other tree responses, including recursive file browsing, remain limited to 2 MiB; blob, node/cache, request and index limits are unchanged. These independent budgets still apply, so not every possible repository with 10,000 IDs is guaranteed to fit. No additional files are downloaded eagerly and canonical blob hash verification remains required.

On approved private synthetic data only, repeat the prior 4,000 and 10,000 flat-ID cases, checking home, bookshelf, canonical work and first chapter body, then verify a 10,001-ID manifest is rejected before index or body reads. Confirm the opening message describes the supported size/format limit, not a GitHub access problem. Compare an actual authorization failure separately. Record elapsed time and PSS, and restore the approved fixture after testing. Preserve the prior v12 results as historical rather than treating new CI as device evidence. Do not require the full recursive file browser to enumerate 10,000 objects: its separate 5,000-file and 2 MiB limits are unchanged.
