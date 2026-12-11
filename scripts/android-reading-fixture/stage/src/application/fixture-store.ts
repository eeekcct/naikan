import { positionLimit, type ReadingPersistence, type ReadingPosition, type ReadingScope, type SavedPosition } from '@/integration/reading-persistence';
import { fixtureProvider } from '@/ui/fixture';
import type { Progress, ReadingStore, ReadingTarget } from '@/ui/port';
import { defaultSize, fontSizes } from '@/ui/reading';

type RecordFile = { read(): string | null; write(value: string): boolean };
type RecordData = { positions: SavedPosition[]; size: number; order: number };
const scope = { accountId: 1, repositoryId: 1 } as const;
const defaults = (): Progress => ({ size: defaultSize, positions: [] });
const toPosition = ({ book, edition, chapter, anchor }: ReadingTarget): ReadingPosition => ({ workId: book, editionId: edition, chapterId: chapter, anchor });
const toTarget = ({ workId, editionId, chapterId, anchor }: ReadingPosition): ReadingTarget => ({ book: workId, edition: editionId, chapter: chapterId, anchor });

function knownTarget(target: ReadingTarget) {
  return !!fixtureProvider.books.find(b => b.id === target.book)?.editions.find(e => e.id === target.edition)
    ?.chapters.find(c => c.id === target.chapter)?.blocks.some(b => b.id === target.anchor);
}

// This isolated fixture has no live viewing lease; keep its local two-argument write methods.
function fixturePersistence(file: RecordFile) {
  function load(): RecordData {
    const raw = file.read();
    if (raw === null) return { positions: [], size: defaultSize, order: 0 };
    const { positions, size, order } = JSON.parse(raw);
    let previous = 0;
    if (!Number.isSafeInteger(order) || order < 0 || !fontSizes.some(candidate => candidate === size) ||
        !Array.isArray(positions) || positions.length > positionLimit) throw Error('Invalid fixture record');
    const seen = new Set<string>();
    for (const position of positions) {
      const { book, edition, chapter, anchor } = toTarget(position);
      const key = `${book}/${edition}`;
      if (!knownTarget({ book, edition, chapter, anchor }) || seen.has(key) ||
          !Number.isSafeInteger(position.order) || position.order <= previous || position.order > order) throw Error('Invalid fixture position');
      previous = position.order;
      seen.add(key);
    }
    return { positions, size, order };
  }
  function commit(record: RecordData): true {
    if (file.write(JSON.stringify(record)) !== true) throw Error('Fixture record not saved');
    return true;
  }
  function requireScope(candidate: ReadingScope) {
    if (candidate.accountId !== scope.accountId || candidate.repositoryId !== scope.repositoryId) throw Error('Not the fixture scope');
  }
  return {
    loadPositions(candidate) {
      requireScope(candidate);
      return load().positions;
    },
    savePosition(candidate, position) {
      requireScope(candidate);
      if (!knownTarget(toTarget(position))) throw Error('Not a fixture target');
      const record = load();
      if (record.order === Number.MAX_SAFE_INTEGER) throw Error('Fixture save order exhausted');
      const order = record.order + 1;
      const positions = record.positions.filter(p => p.workId !== position.workId || p.editionId !== position.editionId);
      return commit({ ...record, positions: [...positions, { ...position, order }].slice(-positionLimit), order });
    },
    loadSize(accountId) {
      requireScope({ ...scope, accountId });
      return load().size;
    },
    saveSize(accountId, size) {
      requireScope({ ...scope, accountId });
      if (!fontSizes.some(candidate => candidate === size)) throw Error('Invalid fixture font size');
      return commit({ ...load(), size });
    },
  } satisfies ReadingPersistence;
}

export function createFixtureReadingStore(file: RecordFile): ReadingStore {
  const backing = fixturePersistence(file);
  return {
    load() {
      try {
        return { positions: backing.loadPositions(scope).map(toTarget), size: backing.loadSize(scope.accountId) ?? defaultSize };
      } catch { return defaults(); }
    },
    savePosition(target) {
      try { return backing.savePosition(scope, toPosition(target)); } catch { return false; }
    },
    saveSize(size) {
      try { backing.saveSize(scope.accountId, size); } catch { /* Keep the previous persisted record. */ }
    },
  };
}