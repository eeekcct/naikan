import type { Block, Inline } from '../core/reader-content';
export type Column = { text: string; block: number; start: number; paragraph?: number; heading: boolean };
function plain(items: Inline[]): string | undefined {
  let s = '';
  for (const item of items) {
    if (item.kind === 'image' || item.kind === 'code' || item.kind === 'link') return;
    if (item.kind === 'break') {
      s += '\n';
      continue;
    }
    if (item.kind === 'text') {
      s += item.text;
      continue;
    }
    if ('children' in item) {
      const nested = plain(item.children);
      if (nested === undefined) return;
      s += nested;
    }
  }
  return s;
}
function clusters(text: string) {
  const glyphs = text.match(/(?:\p{Regional_Indicator}{2}|.)(?:\p{Mark}|\p{Emoji_Modifier}|\u200d.)*/gu) ?? [];
  const cells: string[] = [];
  const digit = (i: number) => /^[0-9]$/.test(glyphs[i] ?? '');
  for (let i = 0; i < glyphs.length; i++) {
    if (!digit(i - 1) && digit(i) && digit(i + 1) && !digit(i + 2)) {
      cells.push(glyphs[i] + glyphs[i + 1]);
      i++;
    } else cells.push(glyphs[i]);
  }
  return cells;
}
export function verticalColumns(blocks: Block[], rows: number) {
  if (!Number.isSafeInteger(rows) || rows < 2) return;
  const columns: Column[] = [];
  for (let block = 0; block < blocks.length; block++) {
    const b = blocks[block];
    if (b.kind !== 'heading' && b.kind !== 'paragraph') return;
    const s = plain(b.inlines);
    if (s === undefined) return;
    let start = 0;
    for (const line of s.split('\n')) {
      const chars = clusters(line.normalize('NFC'));
      for (let i = 0; i < chars.length; ) {
        let end = Math.min(chars.length, i + rows);
        while (
          end - i > 1 &&
          end < chars.length &&
          (/[、。，．」』）！？〕］】〉》ぁぃぅぇぉっゃゅょァィゥェォッャュョー]/.test(chars[end]) ||
            /[「『（〔［【〈《]/.test(chars[end - 1]))
        )
          end--;
        const text = chars.slice(i, end).join('');
        columns.push({
          text,
          block,
          start,
          heading: b.kind === 'heading',
          paragraph: b.kind === 'paragraph' ? b.paragraphIndex : undefined,
        });
        start += text.length;
        i = end;
      }
      start++;
    }
  }
  return columns.length ? columns : undefined;
}
export function pageFor(columns: Column[], perPage: number, anchor?: Pick<Column, 'block' | 'start'>) {
  if (!anchor) return 0;
  const next = columns.findIndex(
    (col) => col.block > anchor.block || (col.block === anchor.block && col.start > anchor.start),
  );
  return Math.floor(Math.max(0, (next < 0 ? columns.length : next) - 1) / perPage);
}
const punctuation: Record<string, string> = {
  '。': '︒',
  '、': '︑',
  '「': '﹁',
  '」': '﹂',
  '『': '﹃',
  '』': '﹄',
  '（': '︵',
  '）': '︶',
  ー: '︱',
  '【': '︻',
  '】': '︼',
  '《': '︽',
  '》': '︾',
  '〈': '︿',
  '〉': '﹀',
  '［': '﹇',
  '］': '﹈',
  '：': '︓',
  '！': '︕',
  '？': '︖',
  '…': '︙',
  '—': '︱',
};
export function upright(text: string) {
  return clusters(text)
    .map((c) => punctuation[c] ?? c)
    .join('\n');
}
