import type { Category, Config, Metadata, Shelf, ViewKind, Work } from './config';
import { matchGlob, regular, resolvePath, type Snapshot } from './catalog-path';
export * from './catalog-path';

const anyMatch = (patterns: readonly string[], path: string) => patterns.some(pattern => matchGlob(pattern, path));
export function categoriesFor(config: Config, path: string): Category[] {
  return config.categories.filter(category => anyMatch(category.include, path));
}

const markdown = /\.(md|markdown)$/i;
const text = /\.(txt|text|log)$/i;
const image = /\.(png|jpe?g)$/i;
const table = /\.(csv|tsv)$/i;
function builtInKind(path: string): ViewKind | 'unsupported' {
  return markdown.test(path) ? 'markdown' : text.test(path) ? 'text' : image.test(path) ? 'image' : table.test(path) ? 'table' : 'unsupported';
}
export function viewFor(config: Config, path: string): ViewKind | 'unsupported' {
  const override = config.views.find(view => anyMatch(view.include, path))?.kind;
  const byExtension = builtInKind(path);
  if (!override) return byExtension;
  if (override === byExtension || ((override === 'markdown' || override === 'text') && (byExtension === 'markdown' || byExtension === 'text'))) return override;
  return 'unsupported';
}

export type WorkReference = { work: Work; status: 'available' | 'pending' | 'unavailable' | 'invalid' };
export function validateReferences(snapshot: Snapshot, config: Config): { bookshelf: Record<Shelf, WorkReference[]>; metadata: Metadata[] } {
  const bookshelf: Record<Shelf, WorkReference[]> = { fiction: [], technical: [] };
  for (const work of config.bookshelf) {
    const states = new Set(work.editions.flatMap(edition => edition.chapters.map(chapter => {
      const result = resolvePath(snapshot, chapter.path);
      if (result.status === 'pending' || result.status === 'unavailable') return result.status;
      if (result.status !== 'found' || !regular(result.entry)) return 'invalid';
      const view = viewFor(config, chapter.path);
      return view === 'markdown' || view === 'text' ? 'available' : 'invalid';
    })));
    const status = states.has('invalid') ? 'invalid' : states.has('unavailable') ? 'unavailable' : states.has('pending') ? 'pending' : 'available';
    bookshelf[work.shelf].push({ work, status });
  }
  const metadata = config.search.metadata.filter(item => {
    const result = resolvePath(snapshot, item.path);
    return result.status === 'found' && regular(result.entry);
  });
  return { bookshelf, metadata };
}

const included = (config: Config, path: string) => !anyMatch(config.search.exclude, path) && anyMatch(config.search.include, path);
export function headingEligible(config: Config, path: string, source: 'visited' | 'batch'): boolean {
  if (!markdown.test(path) || !included(config, path)) return false;
  return config.search.headings === undefined ? source === 'visited' : anyMatch(config.search.headings, path);
}

export type SearchKind = 'heading' | ViewKind | 'unsupported';
export type SearchHit = { repositoryId: number; snapshotSha: string; path: string; kind: SearchKind; label: string; categories: string[]; headingId?: string; heading?: string };
type SearchRow = { hit: SearchHit; fields: string[]; headingOrder: number };
export type SearchReason = 'tree-pending' | 'tree-unavailable' | 'headings-pending' | 'index-limit' | 'batch-limit';
export type SearchIndex = { repositoryId: number; snapshotSha: string; rows: readonly SearchRow[]; reasons: readonly SearchReason[]; coverage: 'preparing' | 'partial' | 'complete' };
export type HeadingBatch = ReadonlyMap<string, {
  source: 'visited' | 'batch'; snapshotSha: string; blobSha: string; headings: readonly { id: string; text: string }[];
}>;
const normalize = (text: string) => text.normalize('NFKC').toLowerCase().replace(/\s+/gu, ' ').trim();
const compare = (a: string, b: string) => a < b ? -1 : a > b ? 1 : 0;
const limit = 50_000;

export function buildSearchIndex(snapshot: Snapshot, config: Config, options: {
  headings?: HeadingBatch; maxItems?: number; batchLimited?: boolean;
} = {}): SearchIndex {
  const rows: SearchRow[] = [];
  const reasons = new Set<SearchReason>();
  const root = snapshot.directories.get('') ?? 'pending';
  const maxItems = Math.min(limit, Math.max(0, options.maxItems ?? limit));
  if (root === 'pending') reasons.add('tree-pending');
  if (root === 'unavailable') reasons.add('tree-unavailable');
  if (options.batchLimited) reasons.add('batch-limit');
  const metadata = new Map(config.search.metadata.map(item => [item.path, item]));
  const add = (hit: SearchHit, fields: string[], headingOrder: number) => {
    if (rows.length >= maxItems) { reasons.add('index-limit'); return; }
    rows.push({ hit, fields: fields.map(normalize), headingOrder });
    if (rows.length === maxItems) reasons.add('index-limit');
  };
  const pendingHeadings: { hit: SearchHit; headings: readonly { id: string; text: string }[] }[] = [];
  for (const [path, entry] of [...snapshot.entries].sort(([a], [b]) => compare(a, b))) {
    const resolution = resolvePath(snapshot, path);
    if (resolution.status !== 'found') continue;
    if (entry.type === 'tree') {
      const state = snapshot.directories.get(path) ?? 'pending';
      if (state !== 'complete') reasons.add(state === 'pending' ? 'tree-pending' : 'tree-unavailable');
      continue;
    }
    if (!regular(entry) || !included(config, path)) continue;
    const category = categoriesFor(config, path);
    const meta = metadata.get(path);
    const name = path.slice(path.lastIndexOf('/') + 1);
    const hit = { repositoryId: snapshot.repositoryId, snapshotSha: snapshot.sha, path, kind: builtInKind(path), label: meta?.title || name, categories: category.map(c => c.id) };
    add(hit, [name, path, ...(meta?.title ? [meta.title] : []), ...(meta?.tags ?? []), ...category.flatMap(c => [c.id, c.label])], -1);
    const extracted = options.headings?.get(path);
    if (extracted && extracted.snapshotSha === snapshot.sha && extracted.blobSha === entry.sha && headingEligible(config, path, extracted.source)) {
      pendingHeadings.push({ hit, headings: extracted.headings });
    }
    else if (headingEligible(config, path, 'batch')) reasons.add('headings-pending');
  }
  // Name/path entries take precedence over headings when the index exhausts its budget.
  for (const { hit, headings } of pendingHeadings) {
    for (const [order, heading] of headings.entries()) {
      if (rows.length >= maxItems) { reasons.add('index-limit'); break; }
      add({ ...hit, kind: 'heading', headingId: heading.id, heading: heading.text }, [heading.text], order);
    }
  }
  return { repositoryId: snapshot.repositoryId, snapshotSha: snapshot.sha, rows, reasons: [...reasons],
    coverage: root === 'pending' && snapshot.entries.size === 0 ? 'preparing' : reasons.size ? 'partial' : 'complete' };
}

export function searchIndex(index: SearchIndex | readonly SearchIndex[], query: string, filters: {
  kind?: SearchKind; category?: string; repositoryId?: number;
} = {}): { status: 'empty-query' | 'no-match' | 'results'; coverage: SearchIndex['coverage']; reasons: SearchReason[]; hits: SearchHit[] } {
  const indexes = ('rows' in index ? [index] : index).filter(item => filters.repositoryId === undefined || filters.repositoryId === item.repositoryId);
  const coverage = indexes.length && indexes.every(item => item.coverage === 'preparing') ? 'preparing' :
    indexes.some(item => item.coverage !== 'complete') ? 'partial' : 'complete';
  const reasons = [...new Set(indexes.flatMap(item => item.reasons))];
  const phrase = normalize(query);
  if (!phrase) return { status: 'empty-query', coverage, reasons, hits: [] };
  const terms = phrase.split(' ');
  const ranked: { row: SearchRow; rank: number }[] = [];
  for (const item of indexes) for (const row of item.rows) {
    const { hit } = row;
    if (filters.repositoryId !== undefined && hit.repositoryId !== filters.repositoryId || filters.kind && hit.kind !== filters.kind ||
      filters.category && !hit.categories.includes(filters.category)) continue;
    if (!terms.every(term => row.fields.some(field => field.includes(term)))) continue;
    const rank = row.fields.some(field => field === phrase) ? 0 : row.fields.some(field => field.startsWith(phrase)) ? 1 : 2;
    ranked.push({ row, rank });
  }
  const hits = ranked.sort((a, b) => a.rank - b.rank || a.row.hit.repositoryId - b.row.hit.repositoryId ||
    compare(a.row.hit.path, b.row.hit.path) || a.row.headingOrder - b.row.headingOrder).map(result => result.row.hit);
  return { status: hits.length ? 'results' : 'no-match', coverage, reasons, hits };
}
