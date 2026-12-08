import { validateReferences, type Snapshot } from '../core/catalog';
import type { Config } from '../core/config';
import type { Block, Book, Chapter, ReadingTarget, Result } from '../ui/port';
import { anchorLimit, type ReadingIdentity, type ReadingPosition } from './reading-persistence';

export function materializeShelf(snapshot: Snapshot, config: Config, idFor: (key: string) => string,
  readBlocks: (path: string) => Result<readonly Block[]>, hasAnchor: (path: string, anchor: string) => boolean) {
  const { bookshelf } = validateReferences(snapshot, config);
  const available = new Set([...bookshelf.fiction, ...bookshelf.technical]
    .filter(reference => reference.status === 'available').map(reference => reference.work));
  const readings = new Map<string, Omit<ReadingTarget, 'anchor'>>();
  const chapters = new Map<string, { book: string; edition: string; path: string; chapter: Chapter; identity: ReadingIdentity }>();
  const worksById = new Map<string, Book>();
  const editionsById = new Map<string, string>();
  const chaptersById = new Map<string, string>();
  const books: Book[] = config.bookshelf.filter(work => available.has(work)).map(work => {
    const book = idFor(JSON.stringify([work.id]));
    const entry: Book = { id: book, title: work.label, shelf: work.shelf, subtitle: '', editions: work.editions.map(version => {
      const edition = idFor(JSON.stringify([work.id, version.id]));
      editionsById.set(JSON.stringify([work.id, version.id]), edition);
      return { id: edition, label: version.label, chapters: version.chapters.map(part => {
        const id = idFor(JSON.stringify([work.id, version.id, part.id]));
        const chapter: Chapter = { id, title: part.label,
          // Older port consumers can still read the blocks. Enumerating the shelf never reads a blob.
          get blocks() { const result = readBlocks(part.path); return 'value' in result ? result.value : []; },
        };
        chapters.set(id, { book, edition, path: part.path, chapter, identity: { workId: work.id, editionId: version.id, chapterId: part.id } });
        chaptersById.set(JSON.stringify([work.id, version.id, part.id]), id);
        if (!readings.has(part.path)) readings.set(part.path, { book, edition, chapter: id });
        return chapter;
      }) };
    }) };
    worksById.set(work.id, entry);
    return entry;
  });
  return {
    books,
    readings,
    encodePosition(route: ReadingTarget): ReadingPosition | undefined {
      const target = chapters.get(route.chapter);
      if (!target || target.book !== route.book || target.edition !== route.edition || !hasAnchor(target.path, route.anchor)) return;
      return { ...target.identity, anchor: route.anchor.length <= anchorLimit ? route.anchor : '' };
    },
    decodePosition(position: ReadingPosition): ReadingTarget | undefined {
      const book = worksById.get(position.workId);
      if (!book) return;
      // Empty IDs cannot open a route; the reader shows its edition/chapter reselection UI.
      const edition = editionsById.get(JSON.stringify([position.workId, position.editionId])) ?? '';
      const chapter = chaptersById.get(JSON.stringify([position.workId, position.editionId, position.chapterId])) ?? '';
      return { book: book.id, edition, chapter, anchor: chapter ? position.anchor : '' };
    },
    chapter(book: string, edition: string, id: string): Result<Chapter> {
      const target = chapters.get(id);
      if (!target || target.book !== book || target.edition !== edition) return { status: 'missing' };
      const result = readBlocks(target.path);
      return 'value' in result ? { status: result.status, value: { id, title: target.chapter.title, blocks: result.value } } : result;
    },
  };
}
