import { test, expect } from 'bun:test';
import { catalog, emptyFilter, evaluate, ordered, toggle, remember } from '../src/brain/catalog';
import { timeGroup, nearest, routeAxis } from '../src/brain/activity';
import { pageFor, verticalColumns, upright } from '../src/brain/vertical';
import type { Block } from '../src/core/reader-content';
import type { Obj } from '../src/brain/model';
const book = (id: string, tags: string[], time = '2026-01-01'): Obj => ({
  id,
  title: id,
  raw: { updated_at: time },
  tags,
  aliases: ['ＡＢＣ'],
  type: 'work',
  data: {},
  status: 'active',
  revision: 1,
  content: [],
  relations: [],
});
const rows = catalog(
  [
    book('a', ['source-work:X', 'lead:Z', 'A', 'B', 'A']),
    book('b', ['source-work:Y', 'lead:Z', 'A'], '2026-02-01'),
    book('c', ['lead:M', 'B']),
  ],
  true,
);
test('shelf combines alternatives within a field and intersects fields', () => {
  const f = toggle(toggle(emptyFilter, 'sources', 'X'), 'sources', 'Y');
  const { matches, counts } = evaluate(rows, 'abc', { ...f, tags: ['B'] });
  expect(matches.map((x) => x.o.id)).toEqual(['a']);
  expect(counts.tags.get('A')).toBe(2);
  expect(counts.tags.has('lead:Z')).toBe(false);
  expect(counts.sources.get('X')).toBe(1);
  expect(toggle(f, 'sources', 'X').sources).toEqual(['Y']);
});
test('all-tag match handles duplicate source tags and updates facet counts', () => {
  const f = { ...emptyFilter, tags: ['A', 'B'] };
  expect(evaluate(rows, '', f).matches.length).toBe(3);
  const result = evaluate(rows, '', { ...f, every: true });
  expect(result.matches.map((x) => x.o.id)).toEqual(['a']);
  expect(result.counts.tags.get('A')).toBe(1);
});
test('date filter, order and normalized recent searches preserve originals', () => {
  expect(
    evaluate(rows, '', { ...emptyFilter, days: 7 }, Date.parse('2026-02-02')).matches.map((x) => x.o.id),
  ).toEqual(['b']);
  expect(ordered(rows, 'date')[0].o.id).toBe('b');
  expect(rows[0].o.id).toBe('a');
  expect(remember(['abc', 'hello'], ' ＡＢＣ ')).toEqual(['ＡＢＣ', 'hello']);
  expect(
    remember(
      Array.from({ length: 8 }, (_, i) => String(i)),
      'term',
    ),
  ).toHaveLength(8);
});
test('large in-memory tag catalog keeps a selectable long tail', () => {
  const many = catalog(
    Array.from({ length: 20000 }, (_, i) => book('book-' + i, ['tag-' + i])),
    true,
  );
  const { matches, counts } = evaluate(many, '', toggle(emptyFilter, 'tags', 'tag-19999'));
  expect(counts.tags.size).toBe(20000);
  expect(matches.map((x) => x.o.id)).toEqual(['book-19999']);
});
test('vertical reflow keeps prose and the current character anchor', () => {
  const text = '山川海空。風🌅雲月星花木森雪鳥';
  const blocks: Block[] = [{ kind: 'paragraph', inlines: [{ kind: 'text', text }], paragraphIndex: 7 }];
  const before = verticalColumns(blocks, 4)!,
    after = verticalColumns(blocks, 5)!;
  expect(before.map((x) => x.text).join('')).toBe(text);
  expect(before[1].text.startsWith('。')).toBe(false);
  expect(after[0].paragraph).toBe(7);
  expect(pageFor(after, 1, before[2])).toBe(1);
  expect(upright('山👩‍💻。')).toBe('山\n👩‍💻\n︒');
});
test('mixed content falls back instead of dropping non-prose', () => {
  expect(verticalColumns([{ kind: 'code', text: 'print(0)' }], 5)).toBeUndefined();
  expect(
    verticalColumns([{ kind: 'paragraph', paragraphIndex: 0, inlines: [{ kind: 'code', text: 'abc' }] }], 5),
  ).toBeUndefined();
});
test('distance and map focus use the original source row across segments', () => {
  const points = [2, 0, 1].map((row) => ({ row, lat: 1, lon: 2 }));
  const column = [{ name: 'distance_m', type: 'number' }];
  const { axis, points: ordered } = routeAxis(
    [points.slice(0, 2), points.slice(2)],
    [['6'], ['10'], ['0']],
    column,
  );
  expect(axis).toEqual([0, 6, 10]);
  expect(ordered[nearest(axis, 0.6)].row).toBe(0);
  for (const invalid of ['', '-1', '15'])
    expect(routeAxis([points], [[invalid], ['10'], ['0']], column).axis).toEqual([0, 1, 2]);
});
test('activity weeks start Monday in the display zone across year boundaries', () => {
  expect(timeGroup('2026-01-04', 'week')).toBe('2025-12-29');
  expect(timeGroup('2026-01-01T01:00:00', 'month')).toBe('2026-01');
  expect(timeGroup('invalid', 'year')).toBe('');
});

test('search prioritizes normalized exact subjects and indexes translated event kinds',()=>{
 const near=book('near', ['kubernetes']),exact=book('Kubernetes',[]),run=book('jog',[]);
 run.raw.profiles={'brain:event':{version:1,data:{kind:'run'}}};
 const data=catalog([near,exact,run],false);
 const q='ＫＵＢＥＲＮＥＴＥＳ';
 expect(ordered(evaluate(data,q,emptyFilter).matches,'default',q)[0].o).toBe(exact);
 expect(evaluate(data,'ランニング',emptyFilter).matches.map(x=>x.o.id)).toEqual(['jog']);
});
