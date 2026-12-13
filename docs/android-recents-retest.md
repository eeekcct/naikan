# Android capture policy and authorization-resume acceptance

Screenshots, screen recording and ordinary Android Overview/Recents previews are permitted. The application does not force FLAG_SECURE or disable Recents screenshots. The operating system or device administrator may impose separate restrictions. This applies regardless of Brain visibility.

The S09 capture/Recents concealment criterion is retired by design, not marked as a successful security test. Prior results remain historical. A Recents preview is not an authorization credential; reopening the actual app must still obey the authorization and session rules.

- Use synthetic data only. Confirm normal screenshot and recording functionality on a device that permits them.
- Preserve the native private-session cover on Activity pause/resume. On returning to the actual application, require fresh authorization before the private reader is uncovered. Valid authorization restores the same session; revoked or unavailable authorization closes it.
- Verify that Back, deep links, navigation and stale responses do not reopen an invalid session.
- Preserve backup/transfer exclusions, token storage and deletion checks, and private data non-persistence. Do not treat screenshots intentionally created by the user or OS-generated task previews as application-managed content caches.
- Check normal lifecycle, rotation and public offline behavior. Record unsupported devices or unavailable evidence as unverified.

Capture permission and Overview visibility are not release blockers. Authorization, credential handling, unintended application persistence and stability remain separate acceptance requirements.
