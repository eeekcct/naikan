# Private GitHub source — GitHub App Device Flow

Adopt GitHub App Device Flow, not PAT input. The isolated native adapter accepts only GitHub App user access tokens (ghu_). No client secret, app private key, backend, or real credentials are required for mock tests. No authentication screen is enabled yet.

## Register the GitHub App
In GitHub settings create an App with Device Flow enabled, webhook disabled, Contents read-only and Metadata read-only, no additional permissions, expiring user access tokens enabled. Install only on explicitly approved repositories. The public Client ID is configuration, not a secret. The App has not been registered by this PR. The app's permissions and the user's access jointly determine access. Selecting a repository in Naikan is not a replacement for restricted installation permissions.

## Authorization implementation
POST to github.com/login/device/code with client_id and offline_access. Display only user_code and the fixed https://github.com/login/device URL; keep device_code in memory. Poll github.com/login/oauth/access_token with the device grant, respecting interval, slow_down (+5 seconds), expiry, denial and cancellation. No arbitrary verification URL or server-provided error text is rendered. Require expiring bearer user tokens and refresh tokens (ghu_/ghr_); refresh using client_id and refresh_token, without a client_secret. Both tokens rotate. Never reuse an old pair after successful rotation. Response size is capped; no credentials in query strings, logs or registry.

Repository reads remain GET-only, use fixed API host and repository identity, bounded streaming and pinned commit/tree. Private indexes never enter shared cache. Abort and authorization failure close reads. Native redirect refusal and HTTP cache behavior remain unverified.

## Remaining integration
- Configure the public Client ID after registration; no arbitrary client ID or token input in production UI. Show the app identity and authorization code only for a user-initiated login, open only the fixed GitHub verification page, allow cancellation.
- Discover authorized installations/repositories via GitHub App user token endpoints, then select a repository. Check access again before opening a private snapshot.
- Store the rotated pair atomically in SecureStore; serialize refreshes and logout, reject expired or revoked credentials, handle failed persistence by reauthorization. Do not enable durable private cache until its protection and deletion policy is verified.
- Test actual SDK 58 native transport on Android using synthetic repositories and disposable credentials, including redirect/cookie/cache behavior, cancellation, app background/resume, rate limits, revocation and secure storage. No real private Brain until acceptance.

References:
- https://docs.github.com/en/apps/creating-github-apps/authenticating-with-a-github-app/generating-a-user-access-token-for-a-github-app
- https://docs.github.com/en/apps/creating-github-apps/authenticating-with-a-github-app/refreshing-user-access-tokens
- https://docs.expo.dev/versions/v58.0.0/

## Integrated preview
The Android workflow reads the public Actions variable `NAIKAN_GITHUB_CLIENT_ID`. The native UI is disabled when absent. Token pairs are stored together in one SecureStore value, scoped to the configured Client ID; refresh and logout writes are serialized. Authorized repositories are enumerated via user installation endpoints, limited to private repositories of installations with read-only permissions. The selected repository is rechecked before reading. Private reading/tab preferences are session-only. Logout clears local credentials and closes the private snapshot; revoke the app authorization in GitHub settings to revoke server-side access. A failed local erase is reported. Private content remains memory-only; neither offline private caching nor private source restoration is complete. The preview is not approved for real personal data until physical-device transport and storage testing.
