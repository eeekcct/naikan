# Private GitHub source — GitHub App Device Flow

Adopt GitHub App Device Flow, not PAT input. The isolated native adapter accepts only GitHub App user access tokens (ghu_). No client secret, app private key, backend, or real credentials are required for mock tests. Authentication is available on native devices after the user enters their own public GitHub App Client ID on the initial GitHub account screen. No build-time Client ID or CI variable is required; initial acceptance is for test data.

## Register the GitHub App
In GitHub settings create an App with Device Flow enabled, webhook disabled, Contents read-only and Metadata read-only, no additional permissions, expiring user access tokens enabled. Install only on explicitly approved repositories. The public Client ID is configuration, not a secret. The App has not been registered by this PR. The app's permissions and the user's access jointly determine access. Selecting a repository in Naikan is not a replacement for restricted installation permissions.

## Authorization implementation
POST to github.com/login/device/code with client_id and offline_access. Display only user_code and the fixed https://github.com/login/device URL; keep device_code in memory. Poll github.com/login/oauth/access_token with the device grant, respecting interval, slow_down (+5 seconds), expiry, denial and cancellation. No arbitrary verification URL or server-provided error text is rendered. Require expiring bearer user tokens and refresh tokens (ghu_/ghr_); refresh using client_id and refresh_token, without a client_secret. Both tokens rotate. Never reuse an old pair after successful rotation. Response size is capped; no credentials in query strings, logs or registry.

Repository reads remain GET-only, use fixed API host and repository identity, bounded streaming and pinned commit/tree. GitHub indexes never enter shared cache. Abort and authorization failure close reads. Native redirect refusal and HTTP cache behavior remain unverified.

## Remaining integration
- Enter and save the public Client ID in the app after registration. UI now shows the authorization code only after user-initiated login, opens the fixed GitHub verification page and permits cancellation.
- Implemented discovery of authorized installations/repositories and recheck before opening. Actual GitHub responses remain unverified.
- Implemented a single SecureStore token-pair record and serialized writes. Device testing of rotation, failure and erasure is still required. Do not enable durable private cache until its protection and deletion policy is verified.
- Test actual SDK 58 native transport on Android using synthetic repositories and disposable credentials, including redirect/cookie/cache behavior, cancellation, app background/resume, rate limits, revocation and secure storage. No real private Brain until acceptance.

References:
- https://docs.github.com/en/apps/creating-github-apps/authenticating-with-a-github-app/generating-a-user-access-token-for-a-github-app
- https://docs.github.com/en/apps/creating-github-apps/authenticating-with-a-github-app/refreshing-user-access-tokens
- https://docs.expo.dev/versions/v58.0.0/

## Integrated preview
The user enters the public Client ID at runtime and saves it locally. Sign-in is disabled until configured. Client ID changes and removal invalidate the active session, erase the previous token pair before saving the new ID, and require new authorization. A failed erase blocks login until retried. Existing build-time Client IDs are no longer used; users must set their own ID. A previous token record is never restored without matching runtime configuration. Token pairs are stored together in one SecureStore value, scoped to the configured Client ID; refresh and logout writes are serialized. Authorized repositories are enumerated via user installation endpoints, limited to public and private repositories of installations with read-only permissions. The selected repository is rechecked before reading. Repository reading/tab preferences are session-only. Logout clears local credentials and closes the current snapshot; revoke the app authorization in GitHub settings to revoke server-side access. A failed local erase is reported. Repository content stays in memory. Native startup always requires a new selection. The preview is not approved for real personal data until physical-device transport and storage testing.

Review: local sign-out cannot be canceled while erasing credentials. Failed token-pair persistence attempts to erase stale credentials, and reloading authorization closes any displayed private snapshot before listing repositories again. Authenticated snapshot requests request no-store; native platform cache/redirect behavior still requires device tests. Slow-down polling honors the server interval and a minimum five-second increase. Local sign-out is not server-side token revocation.

## Repository image previews

Every authenticated GitHub session supports on-demand image previews for public and private repositories. Selecting an image in object details, a gallery, Markdown or a blueprint reads the file from the pinned snapshot. The reader checks the session before and after the read and discards results if the session closes. It never follows remote image URLs or automatically downloads repository book covers.

Repository image bytes stay in the session cache. The viewer requests `cachePolicy="none"` from expo-image. Native decoder caches and behavior on logout, expiry and repository changes still need physical-device testing with synthetic private repositories. Closing a session does not guarantee erasure from native caches.

## Runtime setup
1. Register your own GitHub App with Device Flow and read-only Contents/Metadata permissions; install it on selected repositories.
2. In Naikan, open More > GitHub account and save the Client ID (not App ID, client secret or personal token).
3. Select Sign in to GitHub, open the fixed authorization page, enter the shown code, review the app identity and consent. Select a returned authorized repository. Logout removes the local token pair; remove Client ID also deletes the local configuration. Revoke authorization separately on GitHub if desired. Native Device Flow and secure storage acceptance remain pending.

## Required authorization for all repositories
Native starts at the GitHub account screen; no anonymous repository entry or bundled-sample bypass. A successful Device Flow lists only repositories granted by the user's read-only GitHub App installation, including public repositories. Every open/refresh rechecks installation membership and uses the bearer token with verified identity and visibility; no anonymous fallback. The Web test harness remains synthetic-only. Public and private rows show a folder and a lock respectively. Visibility is also included in the accessibility label and is checked for changes during authorization. Both use the same Android lifecycle handling, 256-request budget and session-scoped storage. No repository can be opened offline. Old local registrations and snapshot files can be removed by confirmation from the account screen. Cleanup targets the old registry, pointer and five snapshot slots, leaving old reading and layout preference keys untouched.

Native navigation guards keep repository detail, file, category and workspace routes unavailable until an authenticated repository is open; losing that session removes those routes from the navigation stack. The transport requires an App user token for every repository.

## Connection failure diagnostics and code copying
The Device Flow challenge offers a user-initiated Copy authorization code action. Only the short display code may be copied, never a device code or token. Android marks the clipboard entry sensitive; the code is also selectable. Clipboard success/failure is reported and is not logged. Expo SDK 58 clipboard dependency is resolved with `expo install` and locked. Repository initialization retains safe stage/reason/HTTP status even if the transport closes during startup; after a snapshot is published, denial/expiry still closes the visible library. Unknown exceptions and unsupported feature names are redacted, and no response body, URL, token or repository name is included in diagnostics. Do not relax authorization, integrity checks or redirect refusal to work around connection failures.

## Git object formats
The reader supports both 40-character SHA-1 and 64-character SHA-256 Git object IDs, pins one format from the commit, and rejects inconsistent tree/blob IDs. Blob verification hashes the exact `blob <byte-length>\\0` header plus raw bytes with the corresponding algorithm. Brain Protocol index SHA-256 checks remain independent and unchanged. No repository reuses content or index bytes across sessions.

## Repository session lifetime

Opening or explicitly refreshing a repository verifies installation membership, ID, name and visibility. A live reader keeps that in-memory snapshot until the original access token expires, the user closes or replaces the session, or a request is denied. There is no recurring membership poll or network check on foreground return. An offline reader can keep using already loaded content. An uncached read can fail without discarding the session.

GitHub-side changes are not detected immediately. Loaded content can remain readable after revocation until expiry or a denied request. HTTP 401, 403 (including rate limiting) or 404 closes the snapshot. A subsequent open checks membership again. Logout, account changes and source switches still cancel the old reader. Nothing is restored from disk after process death.

Android checks the original deadline against both wall time and elapsed time including sleep. Returning to the same Activity and observed session can uncover the reader immediately. A recreated Activity requires a current local ticket from the retained reader. See [Android acceptance](android-recents-retest.md).

Repository reading positions are held in a bounded per-Brain memory map, surviving navigation away from a work and back while that Brain remains open. The map is cleared on session abort and is never serialized. Reloading, closing, switching or logout discards it. Physical device retesting of foreground return, denial and position restoration is required.
