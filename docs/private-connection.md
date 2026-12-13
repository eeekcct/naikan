# Private GitHub source — GitHub App Device Flow

Adopt GitHub App Device Flow, not PAT input. The isolated native adapter accepts only GitHub App user access tokens (ghu_). No client secret, app private key, backend, or real credentials are required for mock tests. Authentication is available on native devices after the user enters their own public GitHub App Client ID on the initial GitHub account screen. No build-time Client ID or CI variable is required; initial acceptance is for test data.

## Register the GitHub App
In GitHub settings create an App with Device Flow enabled, webhook disabled, Contents read-only and Metadata read-only, no additional permissions, expiring user access tokens enabled. Install only on explicitly approved repositories. The public Client ID is configuration, not a secret. The App has not been registered by this PR. The app's permissions and the user's access jointly determine access. Selecting a repository in Naikan is not a replacement for restricted installation permissions.

## Authorization implementation
POST to github.com/login/device/code with client_id and offline_access. Display only user_code and the fixed https://github.com/login/device URL; keep device_code in memory. Poll github.com/login/oauth/access_token with the device grant, respecting interval, slow_down (+5 seconds), expiry, denial and cancellation. No arbitrary verification URL or server-provided error text is rendered. Require expiring bearer user tokens and refresh tokens (ghu_/ghr_); refresh using client_id and refresh_token, without a client_secret. Both tokens rotate. Never reuse an old pair after successful rotation. Response size is capped; no credentials in query strings, logs or registry.

Repository reads remain GET-only, use fixed API host and repository identity, bounded streaming and pinned commit/tree. Private indexes never enter shared cache. Abort and authorization failure close reads. Native redirect refusal and HTTP cache behavior remain unverified.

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
The user enters the public Client ID at runtime and saves it locally. Sign-in is disabled until configured. Client ID changes and removal invalidate the active session, erase the previous token pair before saving the new ID, and require new authorization. A failed erase blocks login until retried. Existing build-time Client IDs are no longer used; users must set their own ID. A previous token record is never restored without matching runtime configuration. Token pairs are stored together in one SecureStore value, scoped to the configured Client ID; refresh and logout writes are serialized. Authorized repositories are enumerated via user installation endpoints, limited to public and private repositories of installations with read-only permissions. The selected repository is rechecked before reading. Private reading/tab preferences are session-only. Logout clears local credentials and closes the current snapshot; revoke the app authorization in GitHub settings to revoke server-side access. A failed local erase is reported. Private content remains memory-only; neither offline private caching nor private source restoration is complete. The preview is not approved for real personal data until physical-device transport and storage testing.

Review: local sign-out cannot be canceled while erasing credentials. Failed token-pair persistence attempts to erase stale credentials, and reloading authorization closes any displayed private snapshot before listing repositories again. Authenticated snapshot requests request no-store; native platform cache/redirect behavior still requires device tests. Slow-down polling honors the server interval and a minimum five-second increase. Local sign-out is not server-side token revocation.

## Private image preview gate

Native builds may opt in with EXPO_PUBLIC_NAIKAN_PRIVATE_IMAGES=1. It remains off by default. Explicit object, gallery and Markdown previews use the existing authenticated pinned transport and are rejected before/after reads when its session closes. No remote image URLs, automatic private book covers, or persistent private media are enabled; expo-image uses cachePolicy=none. Actual native image decoder caches and logout/expiry/source-switch behavior must be tested on synthetic private repositories before enabling for real data. This is not an erasure guarantee.

## Runtime setup
1. Register your own GitHub App with Device Flow and read-only Contents/Metadata permissions; install it on selected repositories.
2. In Naikan, open More > GitHub account and save the Client ID (not App ID, client secret or personal token).
3. Select Sign in to GitHub, open the fixed authorization page, enter the shown code, review the app identity and consent. Select a returned authorized repository. Logout removes the local token pair; remove Client ID also deletes the local configuration. Revoke authorization separately on GitHub if desired. Native Device Flow and secure storage acceptance remain pending.

## Required authorization for all repositories
Native starts at the GitHub account screen; no anonymous repository entry or bundled-sample bypass. A successful Device Flow lists only repositories granted by the user's read-only GitHub App installation, including public repositories. Every open/refresh rechecks installation membership and uses the bearer token with verified identity and visibility; no anonymous fallback. The Web test harness remains synthetic-only. Public snapshot caching is still public-data-only, but opening a saved copy requires an online authorization check, including current public visibility. An already opened cached snapshot remains readable until logout, switch, reload or token expiry. Cold offline startup cannot bypass login. Permission changes are checked on open/refresh, not guaranteed to be detected instantaneously mid-session. Never persist private content. Legacy native public registrations alone grant no access.

Native navigation guards keep repository detail, file, category and workspace routes unavailable until an authenticated repository is open; losing that session removes those routes from the navigation stack. The former anonymous native public-source entry point fails closed. The pure public transport remains only for fixtures and reusable public-data logic.

## Connection failure diagnostics and code copying
The Device Flow challenge offers a user-initiated Copy authorization code action. Only the short display code may be copied, never a device code or token. Android marks the clipboard entry sensitive; the code is also selectable. Clipboard success/failure is reported and is not logged. Expo SDK 58 clipboard dependency is resolved with `expo install` and locked. Repository initialization retains safe stage/reason/HTTP status even if the transport closes during startup; after a snapshot is published, denial/expiry still closes the visible library. Unknown exceptions and unsupported feature names are redacted, and no response body, URL, token or repository name is included in diagnostics. Test these changes on the previously failing synthetic fixture; the original underlying request failure is not yet established. Do not relax authorization, integrity checks or redirect refusal to work around it.

## Git object formats
The Android retest recorded in #40 failed at commit resolution: the returned commit and tree IDs were both 64 lowercase hex characters. The reader supports both 40-character SHA-1 and 64-character SHA-256 Git object IDs, pins one format from the commit, and rejects inconsistent tree/blob IDs. Blob verification hashes the exact `blob <byte-length>\\0` header plus raw bytes with the corresponding algorithm. Brain Protocol index SHA-256 checks remain independent and unchanged. Private sources still bypass reusable public caches. Synthetic tests cover both formats; the actual fixture must be retested on Android.

## Live repository revalidation and private reading session

Live native repository views recheck current GitHub App installation membership (stable repository ID, normalized name and visibility) every 60 seconds while active and immediately on foreground return, using the existing token. Moving to the background cancels the current check; resuming always starts a fresh check, and late responses are ignored. Only one current check is in flight; a 15-second deadline, denial, changed visibility/name, or inability to verify closes the current source and clears session state. A successful empty inventory is distinct from a failed inventory request. Closing, refreshing, switching, signing out or changing the Client ID aborts old checks; late results cannot reopen a source. Token expiry still closes the view. Revocation is not instantaneous, OS scheduling and API availability can affect timing, and explicitly opened public offline copies retain their prior online-open and expiry contract (no periodic network requirement).

Private reading positions are held in a bounded per-Brain memory map, surviving navigation away from a work and back while that Brain remains open. The map is cleared on session abort and is never serialized. Reloading, closing, switching or logout discards it; public reading persistence is unchanged. Physical device retesting of foreground return, denial and position restoration is required.
