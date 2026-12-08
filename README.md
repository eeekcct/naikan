# Naikan synthetic UI

This Expo SDK 58 prototype uses only bundled, fictional fixtures. The connection screens illustrate states but never contact GitHub, accept credentials, or load external content. The native entry point currently uses the same demo provider. See [the first-release proposal](docs/first-release.md) for the production scope.

## Run and verify locally

```sh
bun install --frozen-lockfile
bun x tsc --noEmit
bun run lint
node --test tests/ui-fixture.test.mjs
bun x expo export --platform web
bun x expo serve --port 8175
```

With the export running, use Node.js with built-in TypeScript and WebSocket support and a local Chromium executable:

```sh
node tests/ui-browser.mjs http://127.0.0.1:8175
```

Set `CHROMIUM` to override the binary and `UI_EVIDENCE` to save screenshots. The browser test uses a clean profile and asserts that the demo makes no external HTTP requests.

## Data-provider integration

- The Expo Router files in `src/app/` delegate to screens in `src/ui/`. The root layout currently mounts `DemoProvider`; a future native entry can mount `UiProvider` with `mode: 'native'` and a separate adapter while keeping the web entry on fixtures.
- `src/ui/port.ts` defines `DataProvider`: access and index state, authorized repository/category/book snapshots, local search, tree and document lookups, and retry. The methods are synchronous snapshot reads. An async native adapter must publish updated snapshots through context and enforce authorization both at reads and across async boundaries. Authentication and transport are not implemented by this port or the UI; the native connection screen is a placeholder.
- `ReadingStore` is separate from content. Demo progress uses browser `localStorage` with an in-memory fallback, and only memory on native. A production adapter must scope, gate, persist, and purge positions using the native account and repository access boundary.
