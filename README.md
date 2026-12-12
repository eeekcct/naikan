# Naikan

A mobile-first, read-only viewer for portable knowledge repositories. The new first-release track uses [Brain Protocol](https://github.com/eeekcct/brain-protocol) as the data contract, pinned during development to revision `776e8ea096ae3c847158a8ce56dfaf130396c48b`. It starts from a clean application branch and retains the existing dependency lock and selected pure document parsers.

## Run
```sh
bun install --frozen-lockfile
bun run web
bun x tsc --noEmit
bun run lint
bun test
```
The web preview is an offline synthetic sample. On native platforms a candidate adapter accepts an explicitly entered public GitHub owner/repository, reads the default-branch snapshot without tokens, and supports ordinary text files when no root manifest exists. Public network transport has not been verified on real devices; private repositories and credentials are deliberately unsupported. The sample is independent of the network.

## Candidate coverage
- Home, search, collection/page navigation, redirects, text/Markdown, bookshelf with edition/chapter selection, table, simple bars, metrics and UTC rollups.
- Basic timeline and parent-relation display; unsupported views fall back to lists or metadata.
- Declared attachments are metadata only. The reader validates the subset of the contract it consumes, not full schema conformance.
- No durable reading progress, private authentication, persistent cache, image renderer or store release in this milestone. See [release plan](docs/brain-first-release.md).

Do not commit real personal data or credentials. Source and distribution approvals are separate.

## Navigation design
The root screen starts with search, without a product-name header. The monochrome dashboard and up to three user-configurable destination tabs sit between fixed Home and More. Edit labels, icons and order in More. Preferences are device-local, scoped to the repository and brain identity; the repository is not modified. Unsupported or removed tab targets are shown as unavailable. Detailed screens use the stack; independent per-tab navigation stacks, saved reading positions and full home section editing remain future work.
