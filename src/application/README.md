# App composition

`root.tsx` and `connection-route.tsx` are the isolated web fixture entry points. Native Metro selects their `.native.tsx` counterparts. The native root calls `createNativeApplication()` **without ports**: the release UI explicitly reports disabled access, shows no fixtures or private library, and offers no Device Flow or retry action in that state. No environment flag or Client ID enables it.

Synthetic acceptance injects `NativeApplicationPorts` into `createNativeApplication` and can give the result to the native `ApplicationProvider`. The application owns durable sign-in, startup, lifecycle revalidation, lease expiry, retry and local logout. Route focus owns the challenge; it does not background or cancel a handed-off session. The reader waits for the chapter body before checking a saved anchor, and uses the session-gated `ReadingStore` rather than web storage.

Before supplying release ports, the platform owners need to provide:

- Approved bounded, redirect-rejecting native `GitHubFetch`; no default/global fetch fallback.
- Durable `SessionStorage` with recoverable purge, install boundary and platform validation; see `src/platform/README.md`.
- A lifecycle source that means foreground **and unlocked**, a suitable elapsed clock (including sleep), and device-level app-switcher/lock privacy validation. `AppState` alone does not establish unlock or prevent OS snapshot capture.
- An account/repository-scoped reading backing store covered by verified scoped/full purge. Native route IDs are lease-local today and are intentionally invalid after revalidation drops the lease. Resuming the same saved chapter across leases or restarts requires an authorized stable progress identity or mapping from the repository layer; never reuse stale route IDs as private durable identities.

The app's synthetic tests cover the composition, not real GitHub, durable native storage, or either device OS's release gates.