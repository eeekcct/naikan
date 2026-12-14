# First release: clean Brain Protocol reader

This is a new implementation track, not a merge of the previous experimental app. Use the portable protocol for content, and keep repository access, view resolution and presentation separate. Existing configuration-specific UI is not the contract. Only the proven pure document parsing code and dependency lock are reused.

## Scope and milestones
1. Offline synthetic sample: manifest, stable IDs, redirects, search, collections, pages, documents, books, typed CSV, metrics, UTC rollups, timeline and relationship tree fallback. Native read-only GitHub App snapshot reader; web remains offline.
2. Validate the sample and authenticated adapter on an Android device, including rotation, scrolling, large or invalid input, cancellation and limits. Add image/gallery, true hierarchical tree and durable edition/chapter reading position.
3. Use the same authenticated adapter for every repository. Verify the native transport, token lifecycle, selected-only access, storage, revocation and logout/erasure. No personal repositories are used in tests. Reuse only independently verified components.
4. Verify iOS separately and choose a signed distribution path only after explicit approval. Do not call a successful build a production release.

## Boundaries
The authenticated adapter permits 32 unindexed objects, 5,000 regular files, 256 requests per session, 512 KiB per content body and 2 MiB per tree response (8 MiB for the objects directory). Exceeding a limit is explicit, not an empty library. Limits are candidate constraints; improve lazy metadata fetching before larger libraries. The native implementation requests redirect refusal, omitted credentials and bounded streamed responses; these are code-level controls, not verified native behavior. No secrets are accepted and no persistent cache is used. Web does not connect to GitHub. Text, code and CSV are rendered as data, never executed; media is metadata-only. Unrecognized views use safe fallbacks. Stored data is never modified.

## Acceptance
Typecheck, lint, unit tests and web export; then device install/launch, both synthetic repository visibilities, exact snapshot and error handling, session isolation checks, reading resume, accessibility and distribution gates. CI is not evidence of device or private-data readiness.

## Navigation and visual design
Keep root headers free of product branding. Use system safe areas, search-first home, restrained monochrome surfaces, dense lists and a fixed Home/More shell with up to three configurable object or collection-view shortcuts. Store preferences locally rather than in repository configuration. Detail screens use the existing stack; reading-specific chrome and durable positions, independent tab histories and arbitrary folder shortcuts are follow-up work. Test settings persistence and actual safe-area behavior on devices before release.

## Protocol alignment (revision 9440597)
Read portable index shards first; validate byte size, SHA-256, coverage and canonical metadata on demand. Local query supports tags_any/tags_none; named object, metric and rollup projections drive compatible views. Entry points supply labels and stable destinations, not icons; application chooses icons and up to three slots. GitHub overrides last for the open session. The Web sample can persist its own settings. The authenticated adapter resolves only needed directory trees at the pinned commit; file browser requests a recursive listing lazily. Cache is bounded and memory-only; authorization, native measurement, invalid-index recovery and full schema validation remain release gates. Index caps: 32 shards / 16 MiB / 10,000 objects; no silent partial results. Use synthetic content for acceptance.

Reviewed development baseline: use exact-byte indexed sources, bounded full metadata and directory caches, reject non-regular manifest paths, and reject reads after a repository connection closes. No credentials, private access, distribution, or native acceptance are implied by merging the development branch.

### UI refinement
Keep layout, icons, chart rendering and appearance in the app. The synthetic showcase expands books, concepts, projects and measurements without changing the compact protocol fixtures. A signed axis chart shows actual values (null is missing, not zero), allows inspection and exposes truncated coverage. Typography, fallback cover design, responsive columns, compact rows and reading controls work without fetching new remote media. Browser screenshots are Web evidence, not Android/iOS acceptance.

Reading mode uses a narrow text column, compact chapter controls and suppresses work-level metadata while reading. An identical leading H1 is suppressed only in presentation, without altering stored content. Collections use denser navigation rows. Browser checks distinguish tab controls from similarly named objects.

Review: explicit tab selection is checked by stable test ID and hit testing, including return from a work and landscape geometry. Charts distinguish null from zero, keep a finite axis for extreme values and use readable tick increments. Shelf columns adapt to actual available layout width.

### Taxonomy and compatibility
Classification is snapshot-local, not a directory tree. Keep existing layouts and use More > Browse categories, category detail with direct/descendant selection, linked categories and optional grouped projections. Legacy sources do not require the taxonomy feature. Indexed source metadata must contain exact classifications/category markers; invalid references or unsupported required capabilities reject semantic reading. Opaque content remains metadata-only, not empty content. Device limits and native acceptance remain unchanged.

Review: verify that a shard contains only the standardized metadata projection, even when its digest is correct. Category groups render four at a time with coverage labels; tab targets can be filtered beyond the first 100. Category aliases remain stable navigation targets. Legacy compact fixtures remain supported. The reference reader is not a full JSON Schema validator or production authorization engine.

### Reading resume
Persist a compact versioned locator scoped to stable repository/Brain/work identity (hashed key), edition/chapter, resolved chapter object and revision, optional declared path and paragraph hash/occurrence/heading. Store after opening a chapter or explicitly bookmarking a top-level paragraph. Never infer a matching edition or paragraph across revisions. Expose missing/changed position and manual restart; preserve earlier text via an explicit control. Storage operations serialize per work across reader instances; storage failures are visible. Native uses SecureStore and synthetic Web uses localStorage. Automatic scrolling and native-device validation are not included.

Paragraph bookmarks are limited to chapters with a single supported primary text file; multi-file chapters support chapter-level resume. Browser verification reloads the application before restoring the saved paragraph.

Review: reject ambiguous edition/chapter identifiers for resume; preserve the last successfully stored locator on failed writes, and offer explicit deletion of malformed local records. Chapter selection is not evidence that content was read. Platform-local storage is not a backup. SDK 58 SecureStore limits and persistence: https://docs.expo.dev/versions/v58.0.0/sdk/securestore/.

## Current release gates
The living [v0.1.0 acceptance checklist](release-checklist.md) supersedes the historical milestone ordering and tracks remaining acceptance separately from code implementation. See [Android preview instructions](android-preview.md). No production signing key or distribution authorization is implied.
