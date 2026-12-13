# Public offline snapshot core (not yet wired to device storage)

This candidate captures only explicitly selected regular files from an already authorized public, pinned Source. It rejects private sources and requires enough metadata to reopen a Brain. Exact bytes, repository identity, name, commit, capture time, bounded counts/sizes and checksums are retained. Offline source reads only captured paths; unavailable content is an explicit error and full repository enumeration is disabled. Index reuse is disabled on restore. The result is always labelled partial; the cached commit is not evidence of current visibility or freshness.

The storage interface must replace one record atomically and serialize save/remove. Next: choose an SDK-compatible filesystem or SQLite adapter, add explicit opt-in and partial/stale UI, scope the disk quota, clear on removal/reset, prevent in-flight writes after removal, test crash recovery and device storage behavior. Do not silently fall back on authorization failures; do not cache private snapshots. Local hashes detect accidental corruption, not a malicious local writer. No device disk I/O or offline navigation is enabled by this PR.

A repository can become private after capture. The future UI must clearly explain that previously public copies remain local until removed and never label an offline copy as a currently authorized or current remote snapshot. Include canonical object metadata alongside selected content so the normal reader can verify the declaration offline.

Native candidate: one device-wide copy in two bounded document-directory slots with a SecureStore publication pointer. Explicit save/open/delete only; deletion blocks new save/open operations until completion. Native crash recovery and backup behavior still require physical-device acceptance.

Multiple-copy candidate: four published repository copies and one staging file, retaining the previous single-copy pointer format on migration. Per-record limit is 4 MiB decoded data and about 8.25 MiB serialized text; at most five record files (about 41.25 MiB). Removing a connection or its offline copy affects that repository only. Reset and delete-all clear every slot. Device storage and crash recovery still require acceptance.

Git commit IDs may be SHA-1 or SHA-256. Existing version-1 records remain readable. Differential reuse verifies previous exact bytes against the current live blob ID, size and object format; local envelope and per-file SHA-256 checks are unchanged. Opening a saved copy requires current online App authorization.
