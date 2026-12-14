import { test, expect } from 'bun:test';
import { directory, pageSlice, treeWindow } from '../src/brain/viewer-model';
import { hierarchy } from '../src/brain/hierarchy';
import { showcaseSource } from '../src/brain/showcase';
import { openBrain, collection, views } from '../src/brain/model';
import { galleryEntries } from '../src/brain/gallery';
import { loadImage } from '../src/brain/media';
import { timelineRows } from '../src/brain/timeline';
test('directories count contained files and keep similarly named siblings distinct', () => {
  const paths = ['notes/abc.txt', 'notes/ref/one.md', 'notes/ref/two.md', 'notes/../bad.txt', 'notes2/escape.md'];
  expect(directory(paths, 'notes', '', false)).toEqual([
    { path: 'notes/ref', name: 'ref', count: 2 },
    { path: 'notes/abc.txt', name: 'abc.txt', count: undefined },
  ]);
  expect(directory(paths, 'notes', 'one', false)).toHaveLength(0);
  expect(directory(paths, 'notes', 'ＲＥＦ/ＯＮＥ', true).map((e) => e.path)).toEqual(['notes/ref/one.md']);
  expect(directory(paths, 'notes', 'md', true)).toHaveLength(2);
});
test('all 20k paths are reachable with bounded pages and a searchable tail', () => {
  const paths = Array.from({ length: 20001 }, (_, i) => 'files/entry-' + String(i).padStart(5, '0') + '.txt');
  const items = directory(paths, 'files', '', false);
  const end = pageSlice(items, 400, 50);
  expect(end.visible.map((x) => x.path)).toEqual([paths.at(-1)!]);
  expect(pageSlice(directory(paths, '', '20000.txt', true), 400, 50).page).toBe(0);
  expect(pageSlice([], 4, 50)).toEqual({ page: 0, pages: 1, visible: [] });
});
test('tree search reveals the parent path without losing folded branches', async () => {
  const b = (await openBrain(showcaseSource()))!;
  const o = b.objects.get('learning')!,
    items = collection(b, o);
  const { rows } = hierarchy(b, items),
    closed = new Set(['storage']);
  const folded = treeWindow(rows, closed, '').map((r) => r.r.object.id);
  expect(folded).toContain('storage');
  expect(folded).not.toContain('query-plan');
  expect(folded).toContain('networks');
  expect(treeWindow(rows, closed, 'planning').map((r) => r.r.object.id)).toEqual([
    'storage',
    'database',
    'query-plan',
  ]);
  expect(treeWindow(rows, closed, '').map((r) => r.r.object.id)).toEqual(folded);
  expect(treeWindow(rows, new Set(), '').map((r) => r.r.object.id)).toContain('query-plan');
});
test('timeline pages use the view field and keep undated records out of UTC groups', async () => {
  const b = (await openBrain(showcaseSource()))!;
  const o = b.objects.get('learning')!,
    v = views(o).find((v) => v.kind === 'timeline')!,
    items = collection(b, o);
  const timed = timelineRows([...items, { ...items[0], id: 'missing-date', raw: {} }], v)!;
  expect(timed.total - timed.rows.length).toBe(1);
  expect(timed.rows.at(-1)?.object.id).toBe('storage');
});
test('gallery listing fetches no image bytes, explicit preview loads just the chosen file', async () => {
  const source = showcaseSource(),
    read = source.readBytes!,
    fetched: string[] = [];
  source.readBytes = async (path) => {
    if (path.endsWith('.png')) fetched.push(path);
    return read(path);
  };
  const b = (await openBrain(source))!,
    o = b.objects.get('samples')!;
  const { entries } = galleryEntries(b, collection(b, o));
  expect(entries).toHaveLength(2);
  expect(fetched).toEqual([]);
  const { object, file } = entries[1];
  expect((await loadImage(b, object, file)).width).toBe(1);
  expect(fetched).toEqual(['objects/palette/sand.png']);
});
