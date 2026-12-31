import { decodeUtf8 } from '../core/config-input';
import { tableModel } from '../core/reader-content';
import type { Resource } from './blueprint';
import { sha256 } from './hash';
import { current, fullObject, safePath, type Brain, type Obj } from './model';
import { objectPath } from './storage';

export const documentTypes = new Set([
  'text/csv',
  'text/tab-separated-values',
  'text/plain',
  'text/markdown',
  'application/json',
  'image/svg+xml',
  'application/dxf',
  'application/x-dxf',
  'image/vnd.dxf',
]);

export type DocumentPreview =
  { kind: 'text'; pages: string[] } | { kind: 'table'; header: string[]; rows: string[][] };

export function canReadDocument(b: Brain) {
  return (
    !b.invalid &&
    !!b.source.readBytes &&
    (!b.source.sessionOnly || (!!b.source.mediaSession && !b.source.mediaSession.aborted))
  );
}

// Sources stay inert. A CSV without an unambiguous rectangular header can
// still be read as text. Never render raw SVG, follow URLs or evaluate cells.
export async function readDocument(b: Brain, owner: Obj, r: Resource): Promise<DocumentPreview> {
  const error = () => Error('Blueprint document unavailable.');
  if (
    !canReadDocument(b) ||
    !b.source.readBytes ||
    !r.path ||
    !safePath(r.path) ||
    !r.sha256 ||
    r.object !== owner.id ||
    owner.revision !== r.revision ||
    b.objects.get(owner.id)?.revision !== r.revision ||
    !current(b, owner) ||
    owner.status !== 'active'
  )
    throw error();
  const target = await fullObject(b, owner);
  const media = target.content.find((c) => c.path === r.path)?.media_type.toLowerCase();
  if (!media || !documentTypes.has(media) || !canReadDocument(b)) throw error();
  const bytes = await b.source.readBytes(objectPath(b, target.id, r.path));
  if (!canReadDocument(b) || !bytes.length || bytes.length > 524288 || sha256(bytes) !== r.sha256)
    throw error();
  if (media === 'text/csv' || media === 'text/tab-separated-values') {
    const table = tableModel(bytes, media === 'text/csv' ? 'csv' : 'tsv', 'compact');
    if (table.status === 'ready') {
      const [header, ...rows] = table.rows;
      if (
        header?.length &&
        header.every((s) => s.trim()) &&
        new Set(header).size === header.length &&
        rows.every((row) => row.length === header.length)
      )
        return { kind: 'table', header, rows };
    }
  }
  const text = decodeUtf8(bytes);
  if (
    !text ||
    /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f-\u009f]/u.test(text) ||
    /^version https:\/\/git-lfs\.github\.com\/spec\/v1(?:\r\n|\n|\r|$)/.test(text)
  )
    throw error();
  const pages: string[] = [];
  for (let start = 0; start < text.length;) {
    let end = Math.min(text.length, start + 6000);
    if (end < text.length) {
      const line = text.lastIndexOf('\n', end - 1);
      if (line > start + 3000) end = line + 1;
      else if (/[\ud800-\udbff]/.test(text[end - 1])) end--;
    }
    pages.push(text.slice(start, end));
    start = end;
  }
  return { kind: 'text', pages };
}
