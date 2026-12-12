import { documentModel, tableModel, type DocumentModel } from '../core/reader-content';
import type { Block, Preview, Result } from '../ui/port';

/** The UI port carries text only: never forward inline URLs, raw HTML or image sources. */
function blocksOf(model: DocumentModel): Block[] {
  const blocks: Block[] = [];
  function visit(input: DocumentModel['blocks']) {
    for (const block of input) {
      switch (block.kind) {
        case 'heading': blocks.push({ id: block.heading.id, role: 'heading', text: block.heading.text }); break;
        case 'paragraph': {
          const { anchor, text } = model.paragraphs[block.paragraphIndex];
          if (text) blocks.push({ id: `p:${anchor.hash}:${anchor.occurrence}`, role: 'paragraph', text });
          break;
        }
        case 'code': blocks.push({ id: `code:${blocks.length}`, role: 'code', text: block.text }); break;
        case 'quote': visit(block.blocks); break;
        case 'list': for (const item of block.items) visit(item); break;
        case 'rule': break;
      }
    }
  }
  visit(model.blocks);
  return blocks;
}

export function materializePreview(bytes: Uint8Array, kind: 'markdown' | 'text' | 'table', path: string): Result<Preview> {
  const statusFor = (status: 'size' | 'format' | 'unsupported') =>
    status === 'size' ? 'limit' : status === 'format' ? 'invalid' : 'unsupported';
  if (kind === 'table') {
    const table = tableModel(bytes, /\.tsv$/i.test(path) ? 'tsv' : 'csv');
    if (table.status !== 'ready') return { status: statusFor(table.status) };
    const [first, ...rows] = table.rows;
    if (!first) return { status: 'empty' };
    const padded = (row: readonly string[]) => Array.from({ length: table.columns }, (_, i) => row[i] ?? '');
    return { status: 'ready', value: { kind, columns: padded(first), rows: rows.map(padded) } };
  }
  const parsed = documentModel(bytes, kind);
  if (parsed.status !== 'ready') return { status: statusFor(parsed.status) };
  const blocks = blocksOf(parsed.document);
  return blocks.length ? { status: 'ready', value: { kind, blocks } } : { status: 'empty' };
}
