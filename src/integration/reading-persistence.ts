import type { RepositoryAccess } from '../core/session';

export type ReadingScope = Readonly<{ accountId: number; repositoryId: number }>;

/** Version 1 uses the repository's validated config IDs, not paths or presentation IDs. */
export type ReadingIdentity = Readonly<{ workId: string; editionId: string; chapterId: string }>;
export type ReadingPosition = ReadingIdentity & Readonly<{ anchor: string }>;
export type SavedPosition = ReadingPosition & Readonly<{ order: number }>;

/**
 * Private local backing port. Methods complete synchronously (no queued I/O), and a write
 * acknowledges durable completion or throws. The session's purge/verification must cover
 * these exact namespaces and all backing artifacts. Full purge also removes account settings.
 * Each scope retains at most 100 positions, upserted by work and edition. Assign a durable,
 * increasing save order per account across repositories; partial purge must not reuse it.
 */
export interface ReadingPersistence {
  loadPositions(scope: ReadingScope): readonly SavedPosition[];
  savePosition(scope: ReadingScope, position: ReadingPosition, permit: RepositoryAccess): true;
  loadSize(accountId: number): number | undefined;
  saveSize(accountId: number, size: number, permit: RepositoryAccess): true;
}

export const positionLimit = 100;
export const anchorLimit = 512;
