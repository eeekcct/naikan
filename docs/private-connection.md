# Private GitHub source (candidate, not enabled)

The first implementation step is an isolated snapshot adapter; public repositories use the same GET-only reader. No application screen calls privateSource and no real credential should be entered into the current preview. Tests use synthetic tokens and mock network responses. No production OAuth application or external service is required for this candidate.

## Proposed initial authentication
Use a fine-grained personal access token scoped by the user in GitHub to the one selected repository, Contents: read, Metadata: read, and an expiration date. The token prefix check is only a format check; the app cannot certify the actual token permissions. Do not accept classic PATs or app client secrets. GitHub instructions: https://docs.github.com/en/authentication/keeping-your-account-and-data-secure/managing-your-personal-access-tokens and https://docs.github.com/en/rest/authentication/permissions-required-for-fine-grained-personal-access-tokens.

The candidate constructs only fixed HTTPS GitHub API repository URLs and GET requests. It requests redirect refusal and omitted ambient credentials, checks response URL/visibility/repository identity, bounds streamed bytes and requests, pins commit and tree, and closes the authenticated connection on authentication/authorization or missing-resource responses. The token remains in session memory only, never in connection preferences, logs, cache keys or disk. Aborting closes future reads and drops reader-local maps. Private shards do not enter the reusable public index cache. This is code-level behavior, not proof of platform enforcement or forensic erasure.

## Before exposing authenticated access
- Verify actual SDK 58 native transport on Android using a controlled synthetic repository and disposable test token. Check redirects (including cross-host), cookies, HTTP cache behavior, request cancellation and timeout, response URL and authorization error behavior. Do not send a real token to a test redirect target.
- Design secure credential lifecycle using SecureStore, per-repository identity and explicitly separate public/private registrations. Test store failures, expiration, revocation, logout, app restart, source switching, and partial state recovery. Revalidation before opening any private snapshot is mandatory; revocation cannot guarantee removal of already displayed data without a lifecycle policy.
- Ensure existing reading/tab settings do not store private titles or identifiers outside the approved boundary; define erasure semantics before connecting a real private repository.
- Private content persistence remains disabled until encrypted cache and authorization/eviction behavior are separately reviewed and tested. Do not enable real private sources merely because mocked transport tests pass.

Expo SDK reference: https://docs.expo.dev/versions/v58.0.0/sdk/expo/ and https://docs.expo.dev/versions/v58.0.0/sdk/securestore/.
