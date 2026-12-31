import { fromMarkdown } from 'mdast-util-from-markdown';
import { gfmTableFromMarkdown } from 'mdast-util-gfm-table';
import { gfmTable } from 'micromark-extension-gfm-table';
import { decodeUtf8 } from './config-input';

export type Mention = {start:number; end:number; target:string};
export type Inline =
  | { kind: 'text' | 'code'; text: string; target?: string }
  | { kind: 'emphasis' | 'strong'; children: Inline[] }
  | { kind: 'link'; href: string; children: Inline[] }
  | { kind: 'image'; href: string; alt: string }
  | { kind: 'break' };
export type ParagraphAnchor = { hash: string; occurrence: number };
export type Paragraph = { anchor: ParagraphAnchor; headingId?: string; text: string };
export type Heading = { id: string; text: string; level: number };
export type Block =
  | { kind: 'paragraph'; inlines: Inline[]; paragraphIndex: number }
  | { kind: 'heading'; inlines: Inline[]; heading: Heading }
  | { kind: 'code'; text: string; language?: string }
  | { kind: 'quote'; blocks: Block[] }
  | { kind: 'list'; ordered: boolean; start: number; items: Block[][] }
  | { kind: 'table'; align: ('left' | 'right' | 'center' | null)[]; rows: Inline[][][] }
  | { kind: 'rule' };
export type DocumentModel = { kind: 'markdown' | 'text'; blocks: Block[]; headings: Heading[]; paragraphs: Paragraph[] };
export type DocumentResult = { status: 'ready'; document: DocumentModel } | { status: 'size' | 'format' | 'unsupported' };

type Ast = { type: string; position?: {start:{offset?:number}}; children?: readonly Ast[]; value?: string; url?: string; alt?: string | null;
  depth?: number; lang?: string | null; ordered?: boolean | null; start?: number | null; identifier?: string; align?: readonly ('left' | 'right' | 'center' | null)[] | null };
const remoteImage = /^(?:[a-z][a-z0-9+.-]*:|[\\/])/i;
const badText = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f-\u009f]/u;
const lfsPointer = (text: string) => /^version https:\/\/git-lfs\.github\.com\/spec\/v1(?:\r\n|\n|\r|$)/.test(text);
const whitespace = (text: string) => text.normalize('NFKC').replace(/\s+/gu, ' ').trim();
const titleKey = (s: string) => s.normalize('NFC').replace(/\s+/gu, ' ').trim();
// Only collapse a leading heading when its text is already displayed outside
// the document. Keep the original blocks and paragraph anchors intact.
export function titleOffset(first: Block | undefined, title?: string): 0 | 1 {
  if (!title || first?.kind !== 'heading') return 0;
  const hasAction = (node: Inline): boolean => node.kind === 'link' || node.kind === 'image' || (node.kind === 'text' && !!node.target) ||
    ('children' in node && node.children.some(hasAction));
  const expected = titleKey(title);
  return expected && titleKey(first.heading.text) === expected && !first.inlines.some(hasAction) ? 1 : 0;
}

// A collected first chapter may start with the work title, an H1 repeating it,
// and a short introduction before the actual chapter heading. Never skip prose
// or renumber paragraphs, including when resuming inside the introduction.
export function chapterBlocks(blocks: Block[], work: string, title: string, start: number) {
  const first = blocks[0];
  const repeatedWork = first?.kind === 'paragraph' && titleKey(renderedText(first.inlines)) === titleKey(work)
    && blocks[1]?.kind === 'heading' && blocks[1].heading.level === 1 && titleOffset(blocks[1], work);
  if (repeatedWork) {
    const chapter = blocks[2]?.kind === 'paragraph' ? 3 : 2;
    if (titleOffset(blocks[chapter], title)) {
      return blocks.filter((_, i) => i >= start && i !== 1 && i !== chapter);
    }
  }
  return blocks.slice(Math.max(start, titleOffset(first, title)));
}

const slug = (text: string) => whitespace(text).toLowerCase().replace(/ /g, '-').replace(/[^\p{L}\p{N}\p{M}_-]/gu, '') || 'section';

// Stable 64-bit non-cryptographic fingerprint; this is a reading locator,
// not an integrity or authorization check. Hash UTF-16 units explicitly.
function paragraphHash(text: string): string {
  let hash = 0xcbf29ce484222325n;
  for (let i = 0; i < text.length; i++) hash = BigInt.asUintN(64, (hash ^ BigInt(text.charCodeAt(i))) * 0x100000001b3n);
  return hash.toString(16).padStart(16, '0');
}

export function renderedText(inlines: readonly Inline[]): string {
  const output: string[] = [];
  const stack = [...inlines].reverse();
  while (stack.length) {
    const inline = stack.pop()!;
    switch (inline.kind) {
      case 'text': case 'code': output.push(inline.text); break;
      case 'image': output.push(inline.alt); break;
      case 'break': output.push('\n'); break;
      default: for (let i = inline.children.length - 1; i >= 0; i--) stack.push(inline.children[i]);
    }
  }
  return output.join('');
}

const maxNesting = 128;
export function documentModel(bytes: Uint8Array, kind: DocumentModel['kind'], mentions:readonly Mention[]=[]): DocumentResult {
  if (bytes.length > 2 * 1024 * 1024) return { status: 'size' };
  const source = decodeUtf8(bytes);
  if (source === undefined || badText.test(source)) return { status: 'format' };
  if (lfsPointer(source)) return { status: 'unsupported' };
  const document: DocumentModel = { kind, blocks: [], headings: [], paragraphs: [] };
  const counts = new Map<string, number>();
  let currentHeading: string | undefined;
  function paragraph(inlines: Inline[]): Block {
    const text = renderedText(inlines);
    const hash = paragraphHash(whitespace(text));
    const occurrence = (counts.get(hash) ?? 0) + 1;
    counts.set(hash, occurrence);
    const paragraphIndex = document.paragraphs.push({ text, headingId: currentHeading, anchor: { hash, occurrence } }) - 1;
    return { kind: 'paragraph', inlines, paragraphIndex };
  }
  // Skip earlier spans when processing large tables with one link per row.
  const sorted=[...mentions].sort((a,b)=>a.start-b.start);
  function annotated(text:string, offset?:number):Inline[]{
    // Require an exact mapping to a single visible text node. Never replace
    // markup, escaped text, existing hyperlinks, or inline code.
    if(!mentions.length||offset===undefined||source!.slice(offset,offset+text.length)!==text)
      return [{kind:'text',text}];
    let pos=0;
    const output:Inline[]=[];
    let lo=0,hi=sorted.length;
    while(lo<hi){
      const mid=(lo+hi)>>>1;
      if(sorted[mid].start<offset)lo=mid+1;else hi=mid;
    }
    for(let i=lo;i<sorted.length;i++){
      const {start,end,target}=sorted[i];
      if(start>=offset+text.length)break;
      if(start<offset+pos||end>offset+text.length)continue;
      if(start>offset+pos)output.push({kind:'text',text:text.slice(pos,start-offset)});
      output.push({kind:'text',text:text.slice(start-offset,end-offset),target});
      pos=end-offset;
    }
    if(pos<text.length)output.push({kind:'text',text:text.slice(pos)});
    return output;
  }
  if (kind === 'text') {
    let cursor=0;
    document.blocks = source ? source.split(/(?:\r\n|\n|\r)(?:[^\S\r\n]*(?:\r\n|\n|\r))+/u)
      .filter(Boolean).map(text => {
        const start=source.indexOf(text,cursor);
        cursor=start+text.length;
        return paragraph(annotated(text,start));
      }) : [];
    return { status: 'ready', document };
  }
  let root: Ast;
  try { root = fromMarkdown(source,{extensions:[gfmTable()],mdastExtensions:[gfmTableFromMarkdown()]}); } catch { return { status: 'format' }; }
  const definitions = new Map<string, string>();
  const stack = [root];
  while (stack.length) {
    const node = stack.pop()!;
    if (node.type === 'definition' && node.identifier !== undefined && node.url !== undefined && !definitions.has(node.identifier)) definitions.set(node.identifier, node.url);
    if (node.children) for (let i = node.children.length - 1; i >= 0; i--) stack.push(node.children[i]);
  }
  let nestingExceeded = false, tableCells = 0;
  function inlineNodes(nodes: readonly Ast[] = [], depth = 0, linked = false): Inline[] {
    if (depth > maxNesting) { nestingExceeded = true; return []; }
    return nodes.flatMap((node): Inline[] => {
      switch (node.type) {
        case 'text': return annotated(node.value ?? '',linked?undefined:node.position?.start.offset);
        case 'inlineCode': return [{ kind: 'code', text: node.value ?? '' }];
        case 'break': return [{ kind: 'break' }];
        case 'strong': case 'emphasis': return [{ kind: node.type, children: inlineNodes(node.children, depth + 1, linked) }];
        case 'link': case 'linkReference': {
          const href = node.type === 'link' ? node.url : definitions.get(node.identifier ?? '');
          const children = inlineNodes(node.children, depth + 1, true);
          return href ? [{ kind: 'link', href, children }] : children;
        }
        case 'image': case 'imageReference': {
          const href = node.type === 'image' ? node.url : definitions.get(node.identifier ?? '');
          const alt = node.alt ?? '';
          return href && !remoteImage.test(href) ? [{ kind: 'image', href, alt }] : [{ kind: 'text', text: alt }];
        }
        default: return []; // includes raw HTML
      }
    });
  }
  const used = new Set<string>();
  const nextSuffix = new Map<string, number>();
  function blockNodes(nodes: readonly Ast[] = [], depth = 0): Block[] {
    if (depth > maxNesting) { nestingExceeded = true; return []; }
    return nodes.flatMap((node): Block[] => {
      switch (node.type) {
        case 'paragraph': return [paragraph(inlineNodes(node.children))];
        case 'heading': {
          const inlines = inlineNodes(node.children);
          const text = renderedText(inlines);
          const base = slug(text);
          let suffix = nextSuffix.get(base) ?? 2;
          let id = base;
          while (used.has(id)) id = `${base}-${suffix++}`;
          nextSuffix.set(base, suffix);
          used.add(id);
          const heading = { id, text, level: node.depth ?? 1 };
          currentHeading = id;
          document.headings.push(heading);
          return [{ kind: 'heading', heading, inlines }];
        }
        case 'code': return [{ kind: 'code', text: node.value ?? '', language: node.lang ?? undefined }];
        case 'blockquote': return [{ kind: 'quote', blocks: blockNodes(node.children, depth + 1) }];
        case 'list': return [{ kind: 'list', ordered: !!node.ordered, start: node.start ?? 1,
          items: (node.children ?? []).map(item => blockNodes(item.children, depth + 1)) }];
        case 'table': {
          const align = [...(node.align ?? [])], rows = node.children ?? [];
          // Bound rendered cell count across the document; never silently truncate.
          if (!align.length || align.length > 32 || rows.length > 1001 || (tableCells += rows.length * align.length) > 4000) {
            nestingExceeded = true; return [];
          }
          return [{ kind: 'table', align, rows: rows.map(row => Array.from({length:align.length},(_,i)=>inlineNodes(row.children?.[i]?.children))) }];
        }
        case 'thematicBreak': return [{ kind: 'rule' }];
        default: return []; // includes definitions and raw HTML
      }
    });
  }
  document.blocks = blockNodes(root.children);
  return nestingExceeded ? { status: 'size' } : { status: 'ready', document };
}

// Keep the original header and inline targets when moving through a large table.
export function tableWindow(rows: Inline[][][], query: string, page: number) {
  const filter = query.trim().toLowerCase();
  const data = rows.slice(1).filter(row => !filter || row.some(cell => renderedText(cell).toLowerCase().includes(filter)));
  const total = data.length;
  const pages = Math.max(1, Math.ceil(total / 30));
  const index = Math.max(0, Math.min(page, pages - 1));
  return { rows: [...rows.slice(0, 1), ...data.slice(index * 30, index * 30 + 30)], total, pages, index };
}

export type TableResult = { status: 'ready'; rows: string[][]; columns: number } | { status: 'format' | 'unsupported' } |
  { status: 'size'; limit: 'bytes' | 'rows' | 'columns' | 'cell' };
export function tableModel(bytes: Uint8Array, kind: 'csv' | 'tsv', limits: 'standard' | 'compact' = 'standard'): TableResult {
  // Paged coordinate tables contain many short lines, with a much smaller byte budget.
  const compact = limits === 'compact';
  if (bytes.length > (compact ? 512 * 1024 : 5 * 1024 * 1024)) return { status: 'size', limit: 'bytes' };
  const source = decodeUtf8(bytes);
  if (source === undefined || badText.test(source)) return { status: 'format' };
  if (lfsPointer(source)) return { status: 'unsupported' };
  const delimiter = kind === 'csv' ? ',' : '\t';
  let row: string[] = [];
  const rows: string[][] = [];
  let columns = 0;
  let start = 0;
  let length = 0;
  let state: 'start' | 'bare' | 'quoted' | 'closed' = 'start';
  let fieldEnd = 0;
  let escaped = false;
  const finishCell = (end: number) => {
    const value = source.slice(start, state === 'closed' ? fieldEnd : end);
    row.push(escaped ? value.replace(/""/g, '"') : value);
    length = 0;
    escaped = false;
  };
  for (let i = 0; i <= source.length; i++) {
    const ch = source[i];
    if (state === 'start' && ch === '"') { start = i + 1; state = 'quoted'; continue; }
    if (state === 'quoted' && ch === '"') {
      if (source[i + 1] === '"') { i++; escaped = true; length++; }
      else { state = 'closed'; fieldEnd = i; }
    } else if (state !== 'quoted' && (ch === delimiter || ch === '\r' || ch === '\n' || ch === undefined)) {
      if (ch === undefined && state === 'start' && !row.length) break;
      finishCell(i);
      if (row.length > 100) return { status: 'size', limit: 'columns' };
      if (ch !== delimiter) {
        if (rows.length === (compact ? 20_000 : 10_000)) return { status: 'size', limit: 'rows' };
        rows.push(row);
        columns = Math.max(columns, row.length);
        row = [];
        if (ch === '\r' && source[i + 1] === '\n') i++;
      }
      start = i + 1;
      state = 'start';
    } else {
      if (state === 'closed' || ch === undefined || ch === '"') return { status: 'format' };
      if (state === 'start') state = 'bare';
      const code = source.charCodeAt(i);
      if (code < 0x80) length++;
      else if (code < 0x800) length += 2;
      else if (code >= 0xd800 && code <= 0xdbff) { length += 4; i++; }
      else length += 3;
    }
    if (length > 16 * 1024) return { status: 'size', limit: 'cell' };
  }
  return { status: 'ready', rows, columns };
}
