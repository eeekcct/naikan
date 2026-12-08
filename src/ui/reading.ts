import type { Book, Chapter, DataProvider, Progress, ReadingTarget } from './port';

export const fontSizes = [16, 19, 22, 26, 30] as const;
export const defaultSize = 19;

export function withPosition(positions: ReadingTarget[], target: ReadingTarget) {
  return [...positions.filter(p => p.book !== target.book || p.edition !== target.edition), target].slice(-100);
}

export function readProgress(raw: string | null): Progress {
  try {
    const data: unknown = JSON.parse(raw ?? 'null');
    if (data && typeof data === 'object' && 'size' in data && 'positions' in data && Array.isArray(data.positions)) {
      const valid = (p: unknown): p is ReadingTarget => !!p && typeof p === 'object' &&
        'book' in p && typeof p.book === 'string' && 'edition' in p && typeof p.edition === 'string' &&
        'chapter' in p && typeof p.chapter === 'string' && 'anchor' in p && typeof p.anchor === 'string';
      return { size: fontSizes.find(size => size === data.size) ?? defaultSize, positions: data.positions.filter(valid).slice(-100) };
    }
  } catch { /* An unavailable demo record should not prevent reading. */ }
  return { size: defaultSize, positions: [] };
}

/** Resolve shelf metadata only; reading Chapter.blocks may dispatch a private blob request. */
export function selectReadingChapter(book: Book, requested: Partial<ReadingTarget>, positions: readonly ReadingTarget[]) {
  const last = [...positions].reverse().find(p => p.book === book.id && (!requested.edition || p.edition === requested.edition));
  const editionId = requested.edition ?? last?.edition ?? book.editions[0]?.id;
  const edition = book.editions.find(e => e.id === editionId);
  if (!edition) return { status: 'edition-missing' } as const;
  const chapterId = requested.chapter ?? last?.chapter ?? edition.chapters[0]?.id;
  const chapter = edition.chapters.find(c => c.id === chapterId);
  if (!chapter) return { status: 'chapter-missing', edition } as const;
  const remembered = last?.chapter === chapter.id && !requested.chapter ? last?.anchor : undefined;
  return { status: 'ready', edition, chapter, wanted: requested.anchor ?? remembered } as const;
}

function resolveAnchor(book: string, edition: string, chapter: Chapter, wanted?: string) {
  const block = chapter.blocks.find(b => b.id === wanted);
  const anchor = block?.id ?? chapter.blocks[0]?.id ?? '';
  return {
    target: { book, edition, chapter: chapter.id, anchor },
    notice: wanted && !block ? 'anchor-missing' : undefined,
  } as const;
}

export function resolveReadingTarget(book: Book, requested: Partial<ReadingTarget>, positions: readonly ReadingTarget[]) {
  const selection = selectReadingChapter(book, requested, positions);
  if (selection.status !== 'ready') return selection;
  const { status, edition, chapter, wanted } = selection;
  return { status, edition, chapter, ...resolveAnchor(book.id, edition.id, chapter, wanted) };
}

export function resolveReaderContent(book: Book, requested: Partial<ReadingTarget>, positions: readonly ReadingTarget[], load: DataProvider['chapter']) {
  if (!load) return resolveReadingTarget(book, requested, positions);
  const selection = selectReadingChapter(book, requested, positions);
  if (selection.status !== 'ready') return selection;
  const { edition, chapter, wanted } = selection;
  const result = load(book.id, edition.id, chapter.id);
  if (!('value' in result)) return result;
  return { status: result.status, edition, chapter: result.value, ...resolveAnchor(book.id, edition.id, result.value, wanted) };
}
