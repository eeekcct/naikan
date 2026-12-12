# App composition

`root.tsx` and `connection-route.tsx` are the isolated web fixture entry points. Android Metro selects `root.android.tsx`, which binds the Android GitHub transport, private storage and unlocked foreground lifecycle. Before authorization, only the connection screen is available. Missing or incompatible native ports fail closed; there is no guest or fixture fallback. Other native platforms without a platform adapter remain unavailable.

Synthetic acceptance injects `NativeApplicationPorts` into `createNativeApplication` and can give the result to the native `ApplicationProvider`. The application owns durable sign-in, startup, lifecycle revalidation, lease expiry, retry and local logout. Route focus owns the challenge; it does not background or cancel a handed-off session. The reader waits for the chapter body before checking a saved anchor, and uses the session-gated `ReadingStore` rather than web storage.

The native composition requires:

- Approved bounded, redirect-rejecting native `GitHubFetch`; no default/global fetch fallback.
- Durable `SessionStorage` with recoverable purge, install boundary and platform validation; see `src/platform/README.md`.
- A lifecycle source that means foreground **and unlocked**, a suitable elapsed clock (including sleep), and device-level app-switcher/lock privacy validation. `AppState` alone does not establish unlock or prevent OS snapshot capture.
- A durable private `ReadingPersistence` implementation covered by verified repository-scoped and full-account purge. The authorized repository projection now maps validated work, edition and chapter IDs to the current lease's opaque routes; stale routes and captured stores cannot restore or save across a closed lease. The backing port stores bounded block anchors (which can contain normalized heading text) and save order, not paths, body text or route IDs. Font size is account-scoped. Keep all backing artifacts off backups, logs and the network. The reader currently resolves exact block IDs or falls back to the chapter start; this does not implement the proposal's complete edited-document position recovery.

The app's synthetic tests cover the composition, not real GitHub, durable native storage, or either device OS's release gates.