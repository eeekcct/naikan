# Android screen privacy acceptance (S09)

The application uses FLAG_SECURE on every supported Android version, regardless of repository visibility, including the connection screen and public offline views. API 33+ additionally disables stored Recents screenshots. The native resume cover and authorization rules remain independent.

- Use synthetic data only. Verify the candidate build identity, APK digest, Android version and signer continuity.
- Check direct Overview from a chapter and Home → Overview independently, including the live launcher transition and the resulting task card. Repeat after rotation, screen lock, rapid background/resume and task recreation. Check private, public, offline and connection views.
- Confirm Android screenshots, screenrecord and nonsecure screen sharing cannot capture application content. On devices where the capture is blocked entirely, record that outcome; do not treat a black recording alone as proof of safe Overview or resume behavior.
- For S01 and S09, use a separately authorized external camera pointed at the synthetic test device (or direct observation where recording is unavailable). Review the actual display transition, including frames before authorization completes. Do not disable FLAG_SECURE or modify the candidate to obtain evidence.
- Check normal authorized resume, revoked or unavailable authorization, login, reader navigation and public offline behavior. Record unsupported devices or unavailable evidence as unverified.

This is Android activity protection, not a guarantee against external cameras, compromised OSes or every OEM implementation. Actual device acceptance remains separate from CI. The prior PR #45 result is historical; the earlier API 33 capture allowance no longer applies.
