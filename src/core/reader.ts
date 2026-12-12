import type { Chapter, Edition, Work } from './config';
import type { DocumentModel, ParagraphAnchor } from './reader-content';

export type ReadingScope = { accountId: number; repositoryId: number; workId: string };
export type ReadingPosition = ReadingScope & {
  editionId: string; chapterId: string; blobSha: string; paragraph?: ParagraphAnchor; headingId?: string;
  relative: number; order: number;
};
export function readingPositionKey(scope: ReadingScope & { editionId: string }): readonly [number, number, string, string] {
  return [scope.accountId, scope.repositoryId, scope.workId, scope.editionId];
}

export type ChapterChoice = { kind: 'chapter'; edition: Edition; chapter: Chapter; saved?: ReadingPosition } |
  { kind: 'edition-list'; reason: 'edition-missing' } | { kind: 'chapter-list'; edition: Edition; reason: 'chapter-missing' };
export function chooseChapter({ work, scope, history, editionId, chapterId }: {
  work: Work; scope: ReadingScope; history: readonly ReadingPosition[]; editionId?: string; chapterId?: string;
}): ChapterChoice {
  let latest: ReadingPosition | undefined;
  for (const position of history) {
    if (position.accountId !== scope.accountId || position.repositoryId !== scope.repositoryId ||
      position.workId !== scope.workId || position.workId !== work.id ||
      (editionId !== undefined && position.editionId !== editionId) || !Number.isSafeInteger(position.order) || position.order < 0) continue;
    if (!latest || position.order > latest.order) latest = position;
  }
  const selectedEditionId = editionId ?? latest?.editionId ?? work.editions[0]?.id;
  const edition = work.editions.find(item => item.id === selectedEditionId);
  if (!edition) return { kind: 'edition-list', reason: 'edition-missing' };
  const selectedChapterId = chapterId ?? latest?.chapterId ?? edition.chapters[0]?.id;
  const chapter = edition.chapters.find(item => item.id === selectedChapterId);
  if (!chapter) return { kind: 'chapter-list', reason: 'chapter-missing', edition };
  return { kind: 'chapter', edition, chapter, saved: latest?.chapterId === chapter.id ? latest : undefined };
}

export type RestoredPosition =
  | { kind: 'paragraph'; index: number; relative: number; reason: 'unchanged' | 'matched' }
  | { kind: 'heading'; id: string; reason: 'requested' | 'paragraph-missing' }
  | { kind: 'start'; reason: 'no-position' | 'requested-heading-missing' | 'saved-position-missing' };

// Call only after selecting the chapter within the current authorized scope.
export function restorePosition({ document, blobSha, saved, headingId }: {
  document: DocumentModel; blobSha: string; saved?: ReadingPosition; headingId?: string;
}): RestoredPosition {
  const hasHeading = (id: string) => document.headings.some(heading => heading.id === id);
  if (headingId !== undefined) return hasHeading(headingId) ? { kind: 'heading', id: headingId, reason: 'requested' } :
    { kind: 'start', reason: 'requested-heading-missing' };
  if (!saved) return { kind: 'start', reason: 'no-position' };
  const anchor = saved.paragraph;
  const index = anchor ? document.paragraphs.findIndex(paragraph => paragraph.anchor.hash === anchor.hash &&
    paragraph.anchor.occurrence === anchor.occurrence) : -1;
  if (index >= 0) return { kind: 'paragraph', index,
    relative: Number.isFinite(saved.relative) ? Math.min(1, Math.max(0, saved.relative)) : 0,
    reason: blobSha === saved.blobSha ? 'unchanged' : 'matched' };
  if (saved.headingId !== undefined && hasHeading(saved.headingId)) return { kind: 'heading', id: saved.headingId, reason: 'paragraph-missing' };
  return { kind: 'start', reason: 'saved-position-missing' };
}
