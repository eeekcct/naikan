// Presentation contract. Implementations resolve only IDs they are authorized to expose.
// Reads are snapshots: an async adapter publishes changes, then invalidates the provider.
export type Kind = 'folder' | 'markdown' | 'text' | 'image' | 'table' | 'other';
export type Block = { id: string; role: 'heading' | 'paragraph' | 'code'; text: string };
export type Preview =
  | { kind: 'markdown' | 'text'; blocks: readonly Block[] }
  | { kind: 'image'; uri: string; alt: string; width: number; height: number }
  | { kind: 'table'; columns: readonly string[]; rows: readonly (readonly string[])[] };
export type Entry = { id: string; label: string; path: string; repo: string; kind: Kind; category: string; bytes?: number };
export type SearchHit = Entry & { heading?: string; anchor?: string; reading?: ReadingTarget };
export type Filters = { kind?: Kind; repo?: string; category?: string };
export type Repo = { id: string; label: string; description: string };
export type Shelf = 'fiction' | 'technical';
export type Book = { id: string; title: string; subtitle: string; shelf: Shelf; editions: readonly Edition[] };
export type Edition = { id: string; label: string; chapters: readonly Chapter[] };
export type Chapter = { id: string; title: string; blocks: readonly Block[] };
export type ReadingTarget = { book: string; edition: string; chapter: string; anchor: string };
export type Progress = { size: number; positions: ReadingTarget[] };
export type ReadingStore = { load(): Progress; savePosition(target: ReadingTarget): boolean; saveSize(size: number): void };
export type ContentStatus = 'loading' | 'empty' | 'failed' | 'limit' | 'unsupported' | 'invalid' | 'missing' | 'locked';
export type Result<T> = { status: 'ready' | 'partial'; value: T } | { status: ContentStatus };
export type Directory = { title: string; path: string; entries: readonly Entry[] };
export type Document = { entry: Entry; preview: Preview };
export type Access = 'ready' | 'checking' | 'locked' | 'failed' | 'disabled';

export interface DataProvider {
  readonly access: Access;
  readonly index: 'ready' | 'building' | 'partial';
  readonly repositories: readonly Repo[];
  readonly categories: readonly string[];
  readonly books: readonly Book[];
  search(query: string, filters: Filters): readonly SearchHit[];
  browse(repo: string, folder?: string): Result<Directory>;
  document(id: string): Result<Document>;
  /** Native repositories resolve metadata first and publish the chapter body separately. */
  chapter?(book: string, edition: string, chapter: string): Result<Chapter>;
  retry(): void;
}
