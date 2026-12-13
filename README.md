# Naikan

A mobile-first, read-only viewer for portable knowledge repositories. The new first-release track uses [Brain Protocol](https://github.com/eeekcct/brain-protocol) as the data contract, pinned during development to revision `99d6410fc4f0d8109be83e5fa30afe43bd7fa993`. It starts from a clean application branch and retains the existing dependency lock and selected pure document parsers.

## Run
```sh
bun install --frozen-lockfile
bun run web
bun x tsc --noEmit
bun run lint
bun test
```
The web preview is an offline synthetic sample. On native platforms, sign in with a user-configured GitHub App Client ID to select a repository authorized by its installation, whether public or private. The authenticated adapter reads a pinned default-branch snapshot and supports ordinary text files when no root manifest exists. Device authentication and network acceptance remain pending. The sample is independent of the network.

## Candidate coverage
- Home, search, collection/page navigation, redirects, text/Markdown, bookshelf with edition/chapter selection, table, simple bars, metrics and UTC rollups.
- Basic timeline and parent-relation display; unsupported views fall back to lists or metadata.
- Declared attachments are metadata only. The reader validates the subset of the contract it consumes, not full schema conformance.
- Chapter resume and explicit paragraph bookmarks are implemented; private authentication, persistent content cache, image rendering and distribution remain release gates. See [release plan](docs/brain-first-release.md).

Do not commit real personal data or credentials. Source and distribution approvals are separate.

## Navigation design
The root screen starts with search, without a product-name header. The monochrome dashboard and up to three user-configurable destination tabs sit between fixed Home and More. Edit labels, icons and order in More. Preferences are device-local, scoped to the repository and brain identity; the repository is not modified. Unsupported or removed tab targets are shown as unavailable. Detailed screens use the stack; independent per-tab navigation stacks, automatic scroll tracking and full home section editing remain future work.

## Indexed snapshots
The reader supports the optional portable SHA-256 index (32 shards, 512 KiB per shard, 16 MiB aggregate, 10,000 objects; unindexed fallback remains 32 objects). Metadata search and entry-point navigation are local. Canonical object bytes are verified on detail load; the public adapter walks only needed Git trees and defers recursive file enumeration. An explicit refresh reuses unchanged index bytes in a bounded in-memory repository/Brain cache; blob reads are coalesced within a session. Two offline synthetic brains demonstrate automatic tab changes. No durable cross-session data cache or private access is enabled. API counts are fixture measurements, not live-device measurements.

Review hardening: indexed reads require exact bytes; full metadata cache is limited to 64 entries / 8 MiB of declared bytes, JSON nesting to 64, and directory metadata to 20,000 entries per directory / 50,000 total. Closed public connections reject subsequent reads. These are development limits, not measured production performance.

## Reader UI
The UI uses a restrained system-aware palette, compact icon-and-text rows, responsive typographic book-cover fallbacks, readable chapter controls and signed column charts with an explicit zero axis. The richer synthetic showcase is separate from the small test fixture; browser smoke tests capture light/dark and landscape previews. Actual book-cover media and native acceptance remain future release gates.

## Taxonomy support
Supports Brain Protocol `brain:taxonomy-v1` (revision 99d6410): indexed category markers, stable assignments, DAG traversal, category predicates and overlapping projection groups. Browse categories from More, open categories as ordinary object links or configure a category target as a tab. No additional content fetch is required for category membership. Unknown required features, invalid category references and incomplete indexes fail closed. The app is read-only; it does not distill or reclassify knowledge.

## Reading progress
The reader stores the last opened chapter and optional explicit top-level paragraph bookmark for single-primary-text chapters per repository/Brain/work. Resume never silently substitutes another edition or changed chapter; changed revisions require an explicit restart. Earlier text remains available. Native uses existing SecureStore, Web uses localStorage for synthetic samples. No content bodies or credentials are stored by this feature. Automatic scroll-position tracking, native acceptance and private access remain future work.

Review: storage success is distinguished from the current in-session position, and unreadable saved locators can be explicitly cleared. A saved chapter records selection, not proof of reading completion. Android uninstall may remove saved locators; they are not a backup or canonical knowledge.

## Android preview and first release
See [v0.1.0 acceptance checklist](docs/release-checklist.md) and [Android preview instructions](docs/android-preview.md). The manual Android preview workflow produces a standalone, unsigned arm64 APK under an isolated package ID; it is not the production release. No signing secrets or personal data are used. Build and signature checks use standard tools; native build and device acceptance must be verified separately.

## Registered Brain connections
More registers up to eight authorized public GitHub repositories after a successful open, with normalized names and stable repository IDs. Native startup requires authentication and repository selection; saved registrations alone do not grant access. Switch or refresh explicitly and remove/reset connections. Native preferences use existing SecureStore; Web remains offline and persists only sample selection in localStorage. The compact registry is bounded to 2048 UTF-8 bytes; storage failures and malformed records are visible. Removal clears reusable in-memory index shards, not canonical data or saved reading/tab preferences. Private authentication, durable content cache and physical-device acceptance remain release gates.

Review: check the expected GitHub repository ID immediately after repository metadata, before requesting commits or trees. Removal cancels the active open and reloads the remaining selected connection. Credentials are not registry fields.

## Private connection candidate
The native-only adapter accepts only a GitHub App user access token in memory and shares the bounded GET-only snapshot reader. It is exposed on native devices after the user configures a public Client ID; Web cannot connect. Private sources disable cross-session index reuse. The snapshot adapter persists no token or content; account credentials use a separate SecureStore record. See [private connection design and acceptance](docs/private-connection.md). GitHub App Device Flow and refresh exchange are implemented and tested with mock responses. No PAT input, client secret or private key is used. Client ID registration/configuration and native acceptance remain release gates; authorization UI and credential storage/rotation have been integrated.

### Device Flow integration preview
Create a read-only GitHub App, enable Device Flow, install it only on selected repositories, and enter its public Client ID in Naikan's initial GitHub account screen. No build-time Client ID or GitHub Actions variable is required. Changing/removing the ID signs out and erases the previous local token pair before saving the new configuration. Native More shows Device Flow sign-in, fixed GitHub verification link, authorized public and private repository list, token pair persistence/rotation and local sign-out. Private snapshots, tab choices and reading positions are session-only; the public registry is unchanged. Real private access requires device acceptance; use a synthetic repository and disposable account for first testing. No GitHub App is registered by this code.

## Language
Japanese and English app UI with System (runtime locale), Japanese or English preference in More; persisted using native SecureStore or Web localStorage. Canonical Brain titles, text, entry labels and user-defined tab names are unchanged. Unknown diagnostics retain their original English message. Native system-locale detection and layout require device acceptance.

Branding uses the same concentric open-ring mark across launcher, Android adaptive/themed icon, iOS, web favicon and light/dark splash. PNG assets are committed, with no build-time generator dependency. Native mask and splash appearance require device acceptance.

## Bounded image preview candidate

Object details offer explicit, single-image previews of declared static 8-bit non-interlaced PNG or baseline single-scan JPEG primary files, attachments and covers from public sources. Files are bounded to 512 KiB and 4 Mi pixels, PNG chunks and checksums are checked, ancillary metadata is removed, and the renderer receives an in-memory data URI with caching disabled. Public declared book covers also appear on work details and on opt-in bookshelf pages (12 works per group). Other formats, animation and private sources are not supported by this candidate. Markdown paragraphs offer explicit previews of local declared PNG/JPEG images in the same object; arbitrary external URLs are never fetched. Gallery views list up to 10,000 declared PNG/JPEG images with 20 entries per page and one on-demand preview. JPEG metadata is removed except for a reconstructed, validated EXIF orientation tag; progressive JPEG and Adobe color transforms are not supported. Native decoding and lifecycle acceptance remain pending.

The public connection settings also offer an explicit clear-cache-and-refresh action. It cancels the active source, clears reusable in-memory blob and index caches, and fetches the registered repository again without clearing reading or tab preferences. This is not persistent storage or offline restoration.

### Native login required
On native devices the first screen requires a user-configured GitHub App Client ID and Device Flow login. Public and private repositories are both selected from the App's authorized installation list; there is no anonymous repository entry. Each open/refresh rechecks membership, identity and visibility; public offline copies require online authorization to open. Web remains an isolated synthetic preview. Native auth acceptance is still outstanding.

Git snapshots support SHA-1 and SHA-256 object IDs with consistent format validation and exact-byte Git blob hashing. Portable Brain Protocol SHA-256 integrity checks remain unchanged. See [private connection design](docs/private-connection.md).
