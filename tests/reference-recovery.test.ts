import { test, expect } from 'bun:test';
import { fixture, fixtureSource, indexedFiles } from '../src/brain/fixture';
import { openBrain, collection, collectionResult, search, canonical } from '../src/brain/model';
import { defaultTabs, resolveTab, encodePins, readPins } from '../src/brain/tabs';
import { objectProjection, projectionItems } from '../src/brain/projections';
import { taxonomyFiles } from './fixtures/taxonomy';
let seq = 0;
async function read(files = fixture, indexed = false) {
  return (await openBrain(fixtureSource(indexed ? indexedFiles(files) : files, 'recovery-' + ++seq)))!;
}
// Only synthetic, pre-validation JSON is mutated here.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
function edit(id: string, fn: (o: any) => void, files = fixture) {
  const path = id === 'brain' ? 'brain.json' : 'objects/' + id + '/object.json';
  const obj = JSON.parse(files[path]);
  fn(obj);
  return { ...files, [path]: JSON.stringify(obj) };
}
for (const indexed of [true, false]) {
  test('missing home and entry targets leave search and valid tabs usable, indexed=' + indexed, async () => {
    const b = await read(
      edit('brain', (m) => {
        m.home.push('gone');
        m.entry_points[0].target = 'gone';
      }),
      indexed,
    );
    expect(b.unavailableHome).toBe(1);
    expect(b.home).toContain('library');
    expect(b.entryPoints?.[0].unavailable).toBe('target');
    expect(defaultTabs(b).map((t) => t.entry)).toEqual(['knowledge', 'activity']);
    expect(search(b, 'garden')[0].id).toBe('guide');
  });
  test('missing view or projection does not switch to a different view, indexed=' + indexed, async () => {
    const original = defaultTabs(await read());
    const b = await read(
      edit('brain', (m) => {
        m.entry_points[0].view = 'gone';
        m.entry_points[2].projection = 'gone';
      }),
      indexed,
    );
    expect(b.entryPoints?.map((e) => e.unavailable)).toEqual(['view', undefined, 'projection']);
    expect(resolveTab(b, original[0])).toBeNull();
    expect(resolveTab(b, original[2])).toBeNull();
    expect(resolveTab(b, original[1])?.object.id).toBe('learning');
  });
  test('dangling redirect is isolated, indexed=' + indexed, async () => {
    const b = await read(
      edit('old-guide', (o) => (o.target = 'missing')),
      indexed,
    );
    expect(b.unavailableRedirects).toBe(1);
    expect(canonical(b, 'old-guide')).toBeUndefined();
    expect(canonical(b, 'guide')?.title).toBe('Knowledge garden');
  });
}
test('duplicate entry IDs still invalidate the manifest', async () => {
  await expect(read(edit('brain', (m) => m.entry_points.push(m.entry_points[0])))).rejects.toThrow(
    'Invalid entry point',
  );
});
test('pins follow default labels, preserving custom values and explicit empty choices', async () => {
  const a = await read(),
    tabs = defaultTabs(a);
  tabs[1].label = 'Pinned';
  tabs[1].icon = 'book';
  const b = await read(
    edit('brain', (m) => {
      m.entry_points[0].label = 'Shelf';
      m.entry_points[1].label = 'Changed';
    }),
  );
  const restored = readPins(b, encodePins(a, tabs))!;
  expect(restored[0].label).toBe('Shelf');
  expect(restored[1].label).toBe('Pinned');
  expect(restored[1].icon).toBe('book');
  expect(readPins(b, encodePins(a, []))).toEqual([]);
  expect(readPins(b, JSON.stringify(tabs))).toEqual(tabs);
  expect(readPins(b, null)).toBeNull();
});
test('entry ID reuse cannot retarget a pin, but a canonical redirect remains valid', async () => {
  const a = await read(),
    tabs = defaultTabs(a);
  const b = await read(edit('brain', (m) => (m.entry_points[1].target = 'guide')));
  const pins = readPins(b, encodePins(a, tabs))!;
  expect(resolveTab(b, pins[1])).toBeNull();
  expect(resolveTab(b, { ...pins[1], target: 'old-guide' })?.object.id).toBe('guide');
});
test('partial lists are visible but structured projections cannot silently lose rows', async () => {
  const b = await read(edit('library', (o) => (o.data.query.ids = ['book', 'gone'])));
  const o = b.objects.get('library')!;
  const r = projectionItems(b, o, { kind: 'bookshelf', projection: 'by-shelf' });
  expect(r.items.map((x) => x.id)).toEqual(['book']);
  expect(r.groups?.[0][0]).toBe('fiction');
  expect(r.missing).toBe(1);
  expect(() => objectProjection(b, o, 'by-shelf')).toThrow('Incomplete collection');
});
test('all missing query IDs cannot expand to all items or produce a zero aggregate', async () => {
  const b = await read(edit('activity', (o) => (o.data.query.ids = ['gone'])));
  const o = b.objects.get('activity')!;
  expect(collectionResult(b, o).items).toEqual([]);
  expect(() => collection(b, o)).toThrow('Incomplete collection');
});
test('explicit object projections require a kind', async () => {
  const b = await read(
    edit('library', (o) => {
      delete o.data.projections[0].kind;
    }),
  );
  expect(() => projectionItems(b, b.objects.get('library')!, { kind: 'list', projection: 'by-shelf' })).toThrow(
    'Incompatible',
  );
});
test('missing classifications are not evidence for a negative match', async () => {
  const b = await read(
    edit('note-a', (o) => (o.classifications = ['gone']), taxonomyFiles),
    true,
  );
  expect(b.taxonomy.missingAssignments.has('note-a')).toBe(true);
  expect(b.taxonomy.select({ categories_none: ['operations'] })?.has('note-a')).toBe(false);
  expect(collectionResult(b, b.objects.get('library')!).partialCategories).toBe(true);
  expect(search(b, 'storage').map((x) => x.id)).toContain('note-a');
});
test('a missing parent keeps direct members available but cannot prove a recursive exclusion', async () => {
  const b = await read(
    edit('database-category', (o) => (o.relations = [{ type: 'part_of', target: 'gone' }]), taxonomyFiles),
  );
  expect(b.taxonomy.missingParents.has('database-category')).toBe(true);
  expect(b.taxonomy.members('database-category', false).has('note-b')).toBe(true);
  expect(b.taxonomy.select({ categories_none: ['operations'], include_descendants: true })?.has('note-b')).toBe(
    false,
  );
});
