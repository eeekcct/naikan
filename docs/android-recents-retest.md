# Android Recents protection acceptance (S09)
This change is separate from S01 foreground authorization protection. Do not use real private content or the daily-use phone. Build from the reviewed full commit using the standard Android preview workflow, verify unsigned APK digest and source, locally sign with the existing preview key, and update the MT07 without uninstalling or clearing data.

- API 33+: open a synthetic private chapter with recognizable title/body, invoke Overview/Recents, and confirm no recognizable data in the card. Repeat after background/resume, rotation, cold start, and task recreation. Check public/login screens as well; protection applies to the whole activity.
- API 24–32: repeat if a separate test device is available. FLAG_SECURE also blocks ordinary screenshots and recordings; this is an intentional compatibility trade-off. Record unavailable devices as untested.
- API 33+: normal screenshots/recordings are intentionally not blocked by this change; verify that recording remains available for separate S01 testing.
- Verify valid login, reader navigation, public offline behavior and same-signer update. Record build SHA, APK digest, API, ABI, and observed outcomes using synthetic data only.
- Do not mark S01 fixed based on a blank task card or a blocked recording. Resume-frame verification is separate. Real nonpublic use remains no-go until remaining P0 checks pass.

No daily-use device operations, signing keys, tokens, or real private content in evidence.
