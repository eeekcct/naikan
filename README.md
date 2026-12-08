# Naikan

Naikan is a mobile-first viewer for a knowledge repository. A repository can describe how to browse documents, images, tables, and books through a versioned configuration. See the [first-release proposal](docs/first-release.md).

**Current status:** The Web preview uses fictional fixtures and does not connect to GitHub. On iOS and Android, private GitHub access is intentionally disabled pending a verified native transport and storage path. This is not a release build.

## Run the preview on Windows

With Bun and Node.js installed, open PowerShell in the cloned repository:

```powershell
bun install --frozen-lockfile
bun run web --localhost
```

Open the localhost address from Expo. The Web preview does not need Android SDK, Xcode, a GitHub App, or any credentials. Try the bookshelf, choose an edition, open the reader and change the text size. Reload the page to check that fixture reading progress is restored.

## Verify locally

```sh
bun x tsc --noEmit
bun run lint
bun test
bun x expo export --platform web --source-maps
node scripts/check-web-isolation.mjs dist
bun x expo serve --port 8175
```

With the export running, run `node tests/ui-browser.mjs http://127.0.0.1:8175` in a separate terminal. The smoke test needs a local Chromium binary (`CHROMIUM` overrides the default) and Node.js with built-in WebSocket support. The browser export and source maps exclude native authentication and storage modules. Use synthetic fixtures only when generating screenshots or diagnostics.

## Private-data release gates

- Verify redirect refusal, bounded decoded responses and cancellation on native devices. The current runtime refuses to open a private connection rather than using an unverified backend.
- Verify durable credential and purge storage, device lock, backups and app-switcher privacy on both platforms.
- Supply the bounded persistent cache and a durable, purge-verified backing store for authorized reading progress. Synthetic runtime tests cover stable position mapping across leases and recreated runtimes; device restart and live authorization revocation remain unverified.

See [the application integration notes](src/application/README.md) and [native adapter gates](src/platform/README.md) for the remaining work. No custom backend is required by the proposed architecture.
