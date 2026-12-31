# Naikan

A mobile-first, read-only viewer for portable knowledge repositories. The new first-release track uses [Brain Protocol](https://github.com/eeekcct/brain-protocol) as the data contract, pinned during development to revision `6858ca64e9d28df7f4ebb033ab7eba0ba636fe66`. It starts from a clean application branch and retains the existing dependency lock and selected pure document parsers.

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
- Attachments open on request when a supported preview is enabled. The reader validates the subset of the contract it consumes, not full schema conformance.
- Chapter resume and explicit paragraph bookmarks are implemented; native authentication, session isolation, image rendering and distribution remain release gates. See [release plan](docs/brain-first-release.md).

Do not commit real personal data or credentials. Source and distribution approvals are separate.

## Navigation design
The root screen starts with search, without a product-name header. The monochrome dashboard and up to three user-configurable destination tabs sit between fixed Home and More. Edit labels, icons and order in More. Preferences are device-local, scoped to the repository and brain identity; the repository is not modified. Unsupported or removed tab targets are shown as unavailable. Detailed screens use the stack; independent per-tab navigation stacks, automatic scroll tracking and authoring repository sections remain future work.

## Portable storage and reader limits

- Resolve `brain:object-roots-v1` at the pinned manifest for metadata, text and media. An absent mapped file is an error.
- For `brain:local-chapters-v1`, shelves use indexed metadata and show `source-work:` and `lead:` labels. The reader verifies the complete chapter file, validates UTF-8 boundaries and renders just the selected range. Bookmarks retain edition and chapter IDs. A retired target with a new local chapter offers a restart at the chapter boundary.
- For `brain:dataset-parts-v1`, table pages select 100 logical rows and verify only intersecting CSV files. Aggregates read all input. Each read supports up to 64 files, 5 MiB, 10,000 rows including a header per parsed CSV and 512 KiB per part. Out-of-budget reads fail explicitly.
- Small `brain:paging-v1` bundles support complete membership (64 live objects, 8 MiB of metadata), and ordered part trees. Tree reads are limited to 64 pages and 4 MiB per tree. Queries use the complete authorized metadata. The reader skips generated catalogs and ingestion history. For larger libraries use the flat index. GitHub session request limits still apply.
- Timestamp ordering retains fractional seconds. JSON numbers that cannot round-trip through a JavaScript number or exceed the safe integer range are rejected. The reader performs no bundle rewrites.

## Indexed snapshots
The reader supports the optional portable SHA-256 index (128 shards, 512 KiB per shard, 32 MiB aggregate, 50,000 objects; unindexed fallback remains 32 objects). Metadata search and entry-point navigation are local. Canonical object bytes are verified on detail load; the authenticated adapter walks only needed Git trees and defers recursive file enumeration. Sync checks the default branch and replaces the snapshot only after a changed commit opens successfully. Blob reads are coalesced within that session. Two offline synthetic brains demonstrate automatic tab changes. Repository content stays in memory. API counts are fixture measurements, not live-device measurements.

Review hardening: indexed reads require exact bytes; full metadata cache is limited to 64 entries / 8 MiB of declared bytes, JSON nesting to 64, and directory metadata to 50,000 entries per declared object directory (20 MiB), 20,000 elsewhere (2 MiB) and 75,000 total. Closed connections reject subsequent reads. These are development limits, not measured production performance.

## Reader UI

- Switch the bookshelf between tiles and rows. Search within the shelf or across active metadata, then narrow by searchable tags, source work, lead, type or date where applicable. Tag matching offers any/all. After verifying the index, the reader filters the first 512 items and counts the rest in cancellable batches. The home screen waits for search focus before preparing search rows. Exact selections can reuse a per-view inverted index. Text, date, multi-field and broad queries run in batches. Object lists show 50 rows per page and facet and shelf group pickers show 40. Synthetic tests cover 50,000 works with 400,000 label assignments and a separate 50,000-object mock GitHub tree with lazy detail and body reads.

The indexed reader still verifies every metadata shard before exposing a complete snapshot. For large flat bundles use the reference builder’s `--split-inactive` option to split by individual hash bits. Check the resulting shard count before publishing, as hexadecimal partitioning can produce 256 shards. The GitHub session allows 256 total requests. The manifest can occupy up to 4 MiB on GitHub, while individual content and shard files remain limited to 512 KiB. The in-memory raw shard cache stays at 16 MiB. File browsing is independent and still capped at 40,000 files. These limits apply together. Paged snapshots use the separate reader limits above.
- Jump to article headings, preview internal Markdown links and browse grouped references. Search chapters and switch editions in the reading sheet. Tap the chapter text to show or hide the header and footer. Tap the progress indicator to open the same controls. Drag or tap the progress bar to seek within the chapter. Horizontal text scrolls and shows a percentage. In paged vertical text, swipe right for the next page and left for the previous one. Mixed blocks use the horizontal renderer. Display options and search history are session-local.
- Inspect a route and a series at the same sample. Use cumulative distance when available and monotonic, otherwise point order. The optional local coastline is an overview. [Activity summaries and offline maps](docs/activity-maps.md) describes the accepted data and map limits. No API key, tile download or location permission is required.
- Missing navigation references stay local to the affected section. Pinned entries follow repository labels unless customized and do not silently follow a reused entry ID to a different object. Partial lists warn and dependent aggregates are withheld.

The UI uses a restrained system-aware palette, compact icon-and-text rows, responsive typographic book-cover fallbacks, readable chapter controls and signed column charts with an explicit zero axis. The richer synthetic showcase is separate from the small test fixture; browser smoke tests capture light/dark and landscape previews. Actual book-cover media and native acceptance remain future release gates.

### File and collection viewers

- Browse files in pages of 50, move up via breadcrumbs, or include descendants in a name search. Searching uses the available path list without reading file bodies.
- Data tables retain their 100-row read windows. Hide columns to fit the display and tap a row for all values. Column choices last while the table is open.
- Timeline groups use UTC and provide a separate undated list. Tree search shows matching items with their parents and preserves collapsed branches when search is cleared.
- Filter gallery entries by filename or object title. Select a single preview and step between files. Images and supported PDF pages share fit, 1.5× and 2× controls. Both previews enforce session and byte limits. The native PDF preview still requires its build flag.

## Taxonomy support
Supports Brain Protocol `brain:taxonomy-v1` (revision 99d6410): indexed category markers, stable assignments, DAG traversal, category predicates and overlapping projection groups. Browse categories from More, open categories as ordinary object links or configure a category target as a tab. No additional content fetch is required for category membership. Missing assignments and parent links are flagged. Missing category filters disable their collection. Invalid profile types, hierarchy cycles, unknown required features and incomplete indexes still fail closed. The app is read-only; it does not distill or reclassify knowledge.

## Reading progress
Repository reading positions and explicit paragraph bookmarks last until the open session ends. The Web sample stores reading preferences in localStorage. Resume checks the edition and chapter revision.

## Android preview and first release
See [v0.1.0 acceptance checklist](docs/release-checklist.md) and [Android preview instructions](docs/android-preview.md). The manual Android preview workflow produces a standalone, unsigned arm64 APK under an isolated package ID; it is not the production release. No signing secrets or personal data are used. Build and signature checks use standard tools; native build and device acceptance must be verified separately.

## GitHub repositories

The authorized installation list is the only native repository picker. A lock marks a private repository, a folder marks a public repository, and accessibility labels include visibility. All repositories use the same authenticated read-only transport, session-only history, bookmarks and layout preferences. Switching, account reload and sign-out close the session. Naikan checks the selected repository ID, name and visibility on open and Sync. Returning to a live reader requires no network check. Loaded content can remain readable after revocation until token expiry or a denied request.

The repository card shows the default branch used to open the current snapshot. Tap **Commit SHA** to reveal and select the full hash. **Sync** reads from GitHub without pushing changes. A default branch change at the same commit updates the branch label and keeps the open reader.

The app no longer registers repositories locally or saves or opens offline snapshots. Upgrades with old registrations or offline copies offer a confirmed cleanup action. This leaves credentials, unrelated preferences and GitHub data alone. See [connection and acceptance](docs/private-connection.md).

### Device Flow integration preview
Create a read-only GitHub App, enable Device Flow, install it only on selected repositories, and enter its public Client ID in Naikan's initial GitHub account screen. No build-time Client ID or GitHub Actions variable is required. Changing/removing the ID signs out and erases the previous local token pair before saving the new configuration. Native More shows Device Flow sign-in, fixed GitHub verification link, authorized public and private repository list, token pair persistence/rotation and local sign-out. Real private access requires device acceptance; use a synthetic repository and disposable account for first testing. No GitHub App is registered by this code.

## Language
Japanese and English app UI with System (runtime locale), Japanese or English preference in More; persisted using native SecureStore or Web localStorage. Canonical Brain titles, text, entry labels and user-defined tab names are unchanged. Unknown diagnostics retain their original English message. Native system-locale detection and layout require device acceptance.

The app icon and web favicon use a black geometric mark based on 内 on a white background. Android themed icons use the system palette. The splash screen inverts the mark in dark mode. PNG assets are committed, with no build-time generator dependency. Native mask and splash appearance require device acceptance.

## Image previews

Object details offer explicit, single-image previews of declared static 8-bit non-interlaced PNG or baseline single-scan JPEG primary files, attachments and covers. All authenticated GitHub sessions support image previews. Selecting an image requests its bytes. Opening a repository or browsing a shelf does not fetch covers. Files are bounded to 512 KiB and 4 Mi pixels, PNG chunks and checksums are checked, ancillary metadata is removed, and the renderer receives an in-memory data URI with caching disabled. Bundled sample covers also appear on work details and on opt-in bookshelf pages (12 works per group). Other formats and animation are not supported by this candidate. Markdown paragraphs offer explicit previews of local declared PNG/JPEG images in the same object; arbitrary external URLs are never fetched. Gallery views list up to 10,000 declared PNG/JPEG images with 20 entries per page and one on-demand preview. JPEG metadata is removed except for a reconstructed, validated EXIF orientation tag; progressive JPEG and Adobe color transforms are not supported. Native decoding and lifecycle acceptance remain pending.

Git snapshots support SHA-1 and SHA-256 object IDs with consistent format validation and exact-byte Git blob hashing. Portable Brain Protocol SHA-256 integrity checks remain unchanged. See [private connection design](docs/private-connection.md).

## Entity graph

The [domain registry](https://github.com/eeekcct/brain-protocol/blob/6858ca64e9d28df7f4ebb033ab7eba0ba636fe66/spec/extensions/README.md) separates publishing, products, transactions, creative works and running. Both drafts use `0.1.0-draft`. With no domain flags the reader keeps legacy support, so a missing first declaration cannot be distinguished from an old bundle. With any domain flag, it checks dependencies and visible triggers at open, then checks profiles and external roles when canonical records load. Owner profiles remain untouched. Unknown required features still block opening.

Event distance is an exact decimal in metres. A walk can have a distance. Equipment totals require the running extension in the new draft and count only eligible uses and runs. Only runs contribute metres. Shelf labels, filtering and reader preferences are local choices.

With `brain:entity-graph-v1`, object details show typed values, direct neighbors and dated events grouped by canonical ID. Event instants are grouped by the device’s local day, while date-only records keep their calendar day. Usage is computed on demand across all direct use/run records, independently of the 20-row display pages. The reader checks the remaining request budget, reserves eight requests for navigation and refuses incomplete totals. Only confirmed observations and statements contribute, and missing distances are kept separate.

Primary plain text and Markdown support digest-verified mentions on a single visible text node. Links in code, existing links, changed files, ambiguous or overlapping quotes, and ranges crossing markup fall back to ordinary text. Access to exact bytes is required. Existing relations remain available through Related knowledge. Older brains do not need to enable the feature.

Connections include directly referenced projects and works. Large groups can be searched by title or alias and filtered independently from event history. Long articles initially collapse these links. Markdown tables support 1,000 data rows plus the header, up to 32 columns and 4,000 cells across the document. Each page renders at most 30 data rows, and filtering searches the full table. The reader accepts up to 1,024 verified mentions per object.

Entity pages can show the verified source paragraph or table row on request. A preview reads at most one declared primary file after checking the source object. If the text changed or the anchor cannot be resolved, open the source directly.

### Optional batch reads for usage

Flat indexed snapshots may opt in via manifest extension `org.brain-tools:usage-packs` with numeric value `1`. Readers can ignore this cache. Generate it alongside the index in the same revision and access scope. Never publish it separately. It contains the original metadata including evidence.

1. Sort all active records of kind `run` or `use` with at least one `brain:instrument` relation by ASCII ID, once per record. Include even disputed or stale entries for layout. Resolve redirects and apply status, currency, evidence and instrument checks when computing results.
2. Concatenate the unmodified bytes of their object.json files with **no separator**. Start a new file before a record would exceed 524,288 bytes. Use `usage-packs/00000.pack`, then `00001.pack`, etc. Rebuild on record changes and remove obsolete generated parts.
3. The reader computes offsets from the portable index. Only needed files are read, one at a time. Every selected slice must match its indexed size, SHA-256 and projected metadata. A missing or inconsistent file cancels the calculation. Without this extension ordinary object reads are used within the request budget. Rebuild the cache for histories that would exceed the budget.

### Exploring entities

In a graph-enabled Brain, open an entity to see its aliases, related items grouped by subject, and event history. For example, technology pages prioritize learning notes, projects and books. Equipment pages show events first. Only recorded relations participate. Each section can be narrowed by kind or role when multiple choices exist. Changing the chronological order keeps undated events at the end. Usage totals always refer to the full set of verified usage records, independent of display filters.

Choose **Explore connections** to follow one relationship at a time. Select a previous title to return to it, or **Open details** to leave the trail and open the current item. Each step uses the current snapshot's index, excludes items already on the trail, and displays up to 20 matches per page. The trail stays in memory. An indirect path does not create a new relation.

### Linked graph

The [linked graph draft](https://github.com/eeekcct/brain-protocol/blob/6858ca64e9d28df7f4ebb033ab7eba0ba636fe66/spec/linked-graph.md) extends Entity Graph with three independent declarations.

- `brain:relation-types-v1` activates the six directed roles. Their labels depend on direction. Older snapshots retain their original interpretation.
- `brain:edge-evidence-v1` keeps only a qualification marker in indexed relations. Choose **Show evidence** to verify the source object, including when browsing incoming relations. Equipment usage checks that device’s own evidence, review, conditions and exact time interval. A separate run summary measures the run itself.
- `brain:external-links-v1` exposes pins on the source detail page. On native GitHub connections select an independently authorized repository, then approve its displayed snapshot for one metadata check. A match displays the title and type only. External targets never participate in local traversal or totals. The reader does not discover repositories from IDs, follow redirects, open bodies or grant further access. An unavailable or mismatched target stays unverified.

**Shortest path** searches both directions within 2, 4 or 8 steps. It reports budget exhaustion separately from no match. Interactive search uses a snapshot-local adjacency map built on first use, with limits of 5,000 visited IDs and 20,000 examined groups. Limits apply after opening the snapshot. Paths describe recorded edges and do not establish additional facts.

The optional `pinnedWindow` reader accepts a separately trusted descriptor digest, scope, manifest bytes and page reader. It only reads intersecting pages. The ordinary GitHub viewer uses local metadata and does not assume that a trusted sidecar has been provisioned. Rebuild and fully verify a sidecar before issuing a new binding. Never reuse offsets after changing the pin, direction or subject.

## Subject details

The [reference details draft](https://github.com/eeekcct/brain-protocol/blob/6858ca64e9d28df7f4ebb033ab7eba0ba636fe66/spec/reference-details.md) adds two independent reader capabilities. Open the database in the engineering sample to inspect a conditional value.

- `brain:web-links-v1` also works without the graph. A detail view displays each purpose and destination. Opening an HTTP(S) link requires confirmation of the actual URL. Source locators follow the same policy. No previews or automatic network requests are made for links.
- `brain:property-evidence-v1` requires the entity graph. A value keeps its unit, condition and individual review. Expand its sources to see the check time and selectors. An unavailable historical revision cannot open a different version. Usage sums exclude disputed, unconfirmed or conditional distances with individual evidence while retaining eligible runs.
- Opening an indexed detail verifies its canonical bytes. Neither web links nor property evidence are copied into the list index.

## Entity context

[Entity context](https://github.com/eeekcct/brain-protocol/blob/6858ca64e9d28df7f4ebb033ab7eba0ba636fe66/spec/entity-context.md) is enabled by `brain:entity-context-v1` with the entity graph. A directly purchased item has a separate purchase history. Filter events by explicitly linked actors. A provider or seller does not imply a buyer. Use the event detail to inspect actor evidence. Usage totals always cover all actors.

Open a configuration to inspect its system and components. Counts appear only on the relation that declared them. Purchases and configurations remain independent. Model pages link to individual units without inheriting their personal history. Older snapshots keep the original role semantics.

### Browsing by topic

The repository chooses the members of each collection. A topic list can select articles with explicit IDs and a category, while a separate directory can select entities from the same category. Directory links are available on list views. On a topic, use the shortcuts above the body to open a directly referenced item or list. The full connections panel retains incoming links, reverse history and evidence.

The technology shortcut uses declared outgoing project roles. References, unresolved qualifications and conditional links stay under related subjects. Equipment links alone do not imply ownership, purchase or use. Category details keep entities and history in expandable sections. Search and explicit collection queries still include their requested results.

### Blueprints

Open a concept or project with a [Blueprint v1](https://github.com/eeekcct/brain-protocol/blob/6858ca64e9d28df7f4ebb033ab7eba0ba636fe66/spec/extensions/blueprint.md) to see the design intent, components, connections and specifications. Select a component to narrow the view. The main view is listed first. Select a resource to load its pinned edition. The reader checks the reference and role, and verifies the original image bytes before displaying a pinned drawing. Unavailable resources leave the rest of the design readable.

Select a drawing or 3D model to load it. Android builds include image previews without additional configuration. Part links apply to the selected model edition and do not identify placements in a scene.

### Fabrication from drawings

A [fabrication v1](https://github.com/eeekcct/brain-protocol/blob/6858ca64e9d28df7f4ebb033ab7eba0ba636fe66/spec/extensions/fabrication.md) companion adds an assembly plan, a bill of materials, conventions, dimensions and joint details to the blueprint. Open **Parts and dimensions** to see the material, quantity, finish, shape, sections and applicable overall dimensions for one part. Select **Assembly and checks** to see the pinned procedure without downloading all of its inputs. Select one file under **Input files** to check it in place when the references match. Missing or invalid production details leave the ordinary blueprint usable.

Select an individual drawing or production document to verify its original bytes. Pinned PNG and JPEG drawings offer 4× where useful and 1:1 px for fine details when the original is larger than the 2× view. Rectangular CSV and TSV up to 20,000 rows including the header and 100 columns with distinct nonblank headers have a searchable grid with row details. Plain text, Markdown, JSON, UTF-8 DXF and SVG are paged as inert source text. No scripts, links or embedded images are executed or fetched. Unsupported formats, binary DXF, files above 512 KiB or unavailable revisions can remain unreadable. The reader never opens an archive automatically.

**Related records** uses incoming references in the current snapshot, which may include records other than trials. On a fabrication run, read the isolation conditions and select **Check design and input references** to compare the recorded design and plan revisions and the exact input declarations. Missing historical bindings or substituted or incomplete inputs cannot establish a match. The result concerns references only. Recorded outcomes remain historical, and opening a record does not repeat the build or independently establish fidelity.

### Recipes and 3D assets

The reader accepts the optional [recipe and run profiles](https://github.com/eeekcct/brain-protocol/blob/6858ca64e9d28df7f4ebb033ab7eba0ba636fe66/spec/extensions/recipes.md) and [model v2 and scene v1 profiles](https://github.com/eeekcct/brain-protocol/blob/6858ca64e9d28df7f4ebb033ab7eba0ba636fe66/spec/extensions/scene-3d.md). No additional manifest flag is needed. A recipe lists planned inputs, steps, conditions and checks. A run shows recorded outcomes. File hashes are displayed as recorded. Opening a recipe does not download its inputs, run scripts, or verify historical files.

For an older model or part map in a recipe or run, select **Verify and open this edition**. The reader checks the retained binding, file path and recorded SHA-256 before previewing the model. A missing edition or mismatched file leaves the record readable and the preview unavailable.

Select a related asset and **Open 3D** to request a model. The GitHub reader checks the selected tree, Git blob identity, length and model SHA-256. Closing cancels the model download. Model bytes are session-only and bypass the ordinary text cache. Normal file limits are unchanged. The viewer accepts up to 16 MiB per GLB, 24 MiB total, 32 placement visits, eight levels and 6,000 draw calls. It checks the part map against the selected edition. Historical references use retained bindings only. An unavailable placement is skipped with a warning. A bad map disables part navigation for that model.

Drag to orbit, use zoom or presets, toggle groups, isolate a part, and follow its authorized references. Controls and finish choices are local to each placement. The viewer supports static triangle geometry, quantized attributes, base colors, material variants and linear or stepped transform clips. Lighting is approximate and uses at most the strongest root directional light. It does not load external resources, textures, skins, morph targets, stored HTML or executable attachments. Unsupported assets retain their ordinary detail page.

An updated native build with expo-gl is required. On device, check initial display and cancellation on a slow connection, background and session expiry, rotation, memory after reopening, and navigation from a selected part to its reference and back.
