import { validateReferences, type Snapshot } from '../core/catalog';
import type { Config } from '../core/config';
import type { Block, Book, Chapter, ReadingTarget, Result } from '../ui/port';

export function materializeShelf(snapshot: Snapshot, config: Config, idFor: (key: string) => string,
  readBlocks: (path: string) => Result<readonly Block[]>) {
  const { bookshelf } = validateReferences(snapshot, config);
  const available = new Set([...bookshelf.fiction, ...bookshelf.technical]
    .filter(reference => reference.status === 'available').map(reference => reference.work));
  const readings = new Map<string, Omit<ReadingTarget, 'anchor'>>();
  const chapters = new Map<string, { book: string; edition: string; path: string; chapter: Chapter }>();
  const books: Book[] = config.bookshelf.filter(work => available.has(work)).map(work => {
    const book = idFor(JSON.stringify([work.id]));
    return { id: book, title: work.label, shelf: work.shelf, subtitle: '', editions: work.editions.map(version => {
      const edition = idFor(JSON.stringify([work.id, version.id]));
      return { id: edition, label: version.label, chapters: version.chapters.map(part => {
        const id = idFor(JSON.stringify([work.id, version.id, part.id]));
        const chapter: Chapter = { id, title: part.label,
          // Older port consumers can still read the blocks. Enumerating the shelf never reads a blob.
          get blocks() { const result = readBlocks(part.path); return 'value' in result ? result.value : []; },
        };
        chapters.set(id, { book, edition, path: part.path, chapter });
        if (!readings.has(part.path)) readings.set(part.path, { book, edition, chapter: id });
        return chapter;
      }) };
    }) };
  });
  return {
    books,
    readings,
    chapter(book: string, edition: string, id: string): Result<Chapter> {
      const target = chapters.get(id);
      if (!target || target.book !== book || target.edition !== edition) return { status: 'missing' };
      const result = readBlocks(target.path);
      return 'value' in result ? { status: result.status, value: { id, title: target.chapter.title, blocks: result.value } } : result;
    },
  };
}
