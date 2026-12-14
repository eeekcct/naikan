# Android capture policy and authorization-resume acceptance

Screenshots, screen recording and ordinary Android Overview/Recents previews are permitted. The application does not force FLAG_SECURE or disable Recents screenshots. The operating system or device administrator may impose separate restrictions. This applies regardless of Brain visibility.

The S09 capture/Recents concealment criterion is retired by design, not marked as a successful security test. Prior results remain historical. A Recents preview is not an authorization credential; reopening the actual app must still obey the authorization and session rules.

- Use synthetic data only. Confirm normal screenshot and recording functionality on a device that permits them.
- Preserve the native private-session cover on Activity pause/resume. On returning to the actual application, require fresh authorization before the private reader is uncovered. Valid authorization restores the same session; revoked or unavailable authorization closes it.
- Verify that Back, deep links, navigation and stale responses do not reopen an invalid session.
- Preserve backup/transfer exclusions, token storage and deletion checks, and private data non-persistence. Do not treat screenshots intentionally created by the user or OS-generated task previews as application-managed content caches.
- Check normal lifecycle, rotation and public offline behavior. Record unsupported devices or unavailable evidence as unverified.

Capture permission and Overview visibility are not release blockers. Authorization, credential handling, unintended application persistence and stability remain separate acceptance requirements.

## Activity recreation regression (S01)

A recreated Android Activity must not remain covered indefinitely. A retained private session may reopen only after a fresh check for the current native lifecycle epoch. If the JS root has lost its session, a laid-out safe connection root may recover the abandoned lease, including when the JS runtime is unchanged. A closed lease cannot issue a new authorization ticket. A stale gate from a different Activity cannot clear a current cover.

Use the same synthetic Brain and verify the actual candidate APK. Record process ID and Activity identity separately; rotation alone does not prove Activity recreation. On the test device, repeat the previously failing same-process / different-Activity case at least twice, normal background/resume, lock/unlock, network unavailable on resume, and cold process start. Include a revoked-repository contrast and reauthorization. The app must reach either the connection screen or a freshly authorized reader, without old private content appearing before verification or indefinitely blocking input. Use normal screenshot/recording if permitted by the OS; Recents previews are not part of this criterion.

Native JVM tests exercise the lease policy and host tests exercise lifecycle revisions and canceled authorization. Neither substitutes for the physical recreation regression.
