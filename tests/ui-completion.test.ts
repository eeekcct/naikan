import { test, expect } from 'bun:test';
import { bounds, crop, readLines, regions } from '../src/brain/map-regions';
import { runPage, runRows, decodeTrack, clock } from '../src/brain/runs';
import { defaultHome, dropHome } from '../src/brain/home-preferences';
import { appendMatches, evaluate, emptyFilter, catalog } from '../src/brain/catalog';
import { verticalColumns, upright } from '../src/brain/vertical';
import type { Obj } from '../src/brain/model';

test('drag clamps at either end and leaves the source order intact', () => {
  const items = defaultHome();
  expect(dropHome(items, 0, 9)).toEqual(['recent', 'collections', 'stats']);
  expect(dropHome(items, 2, -4)).toEqual(['collections', 'stats', 'recent']);
  expect(dropHome(items, -1, 1)).toEqual(items);
  expect(items).toEqual(defaultHome());
});
test('offline import discards feature properties and clips crossing lines without bridging disconnected sections', () => {
  const lines = readLines({
    type: 'FeatureCollection',
    features: [
      {
        type: 'Feature',
        properties: { private: 'omit' },
        geometry: {
          type: 'LineString',
          coordinates: [
            [-2, 1, 33],
            [4, 1],
            [4, 4],
            [-2, 4],
          ],
        },
      },
    ],
  });
  expect(bounds(lines)).toEqual([-2, 1, 4, 4]);
  const clipped = crop(lines, [0, 0, 2, 5]);
  expect(clipped).toEqual([
    [
      [0, 1],
      [2, 1],
    ],
    [
      [2, 4],
      [0, 4],
    ],
  ]);
  const stored = [{ name: 'Demo', credit: 'Synthetic', lines: clipped }];
  expect(regions(JSON.stringify(stored))).toEqual(stored);
  expect(crop(lines, [5, 2, 2, 0])).toEqual([]);
  expect(
    crop(
      [
        [
          [179, 44],
          [-179, 44],
        ],
      ],
      [-10, 30, 10, 50],
    ),
  ).toEqual([]);
});
test('malformed or oversized basemaps and missing credit fail without valid output', () => {
  for (const coordinates of [
    [
      [1, 2],
      [3, 91],
    ],
    [
      [1, 2],
      ['3', 5],
    ],
    [[0, 0]],
    Array(24001).fill([0, 0]),
  ]) {
    expect(() => readLines({ type: 'LineString', coordinates })).toThrow();
  }
  expect(() => regions('[{"name":"x","credit":"","lines":[[[1,2],[3,4]]]}]')).toThrow();
  expect(() => regions('not JSON')).toThrow();
});
test('a missing coordinate breaks a line, timestamps determine order, untimed geometry does not fabricate a series', () => {
  const timed = decodeTrack(
    JSON.stringify(
      [3, 1, 2].map((i) => ({
        latitude: i === 2 ? null : 35,
        longitude: 135 + i,
        time: '2026-01-0' + i + 'T00:00:00Z',
        pulse: i === 1 ? 0 : null,
      })),
    ),
  );
  expect(timed.segments.map((s) => s.map((p) => p.row))).toEqual([[1], [0]]);
  expect(timed.samples[1][5]).toBe('0');
  expect(timed.samples[2][5]).toBe('');
  const raw = decodeTrack('{"type":"LineString","coordinates":[[179,0],[-179,1]]}');
  expect(raw.samples).toEqual([]);
  expect(raw.segments[0][1].lon).toBe(-179);
  expect(decodeTrack('{bad').segments).toEqual([]);
});
test('a run can lack route, time, splits or heart rate, generic datasets keep their default viewer', () => {
  const cols = [
    { name: 'time', type: 'datetime' },
    { name: 'distance', type: 'number', unit: 'm' },
    { name: 'duration_s', type: 'integer' },
    { name: 'laps', type: 'string' },
  ];
  const rows = [
    ['2026-01-01T00:00:00Z', '2500', '800', '[{"distance_km":1,"duration_s":320}]'],
    ['', '0', '', 'bad'],
  ];
  expect(runRows(rows, cols.slice(0, 2), 0)).toBeUndefined();
  const runs = runPage(runRows(rows, cols, 0)!, 0);
  expect(runs[0].km).toBe(2.5);
  expect(clock(runs[0].pace)).toBe('05:20');
  expect(clock(3601)).toBe('1:00:01');
  expect(runs[0].pulse).toBeUndefined();
  expect(runs[0].segments).toEqual([]);
  expect(runs[0].laps.length).toBe(1);
  expect(runs[1].laps).toEqual([]);
  expect(clock(runs[1].pace)).toBe('—');
});
test('a declared geographic view keeps precedence over inferred run summaries', () => {
  const cols = [
    { name: 'time', type: 'datetime' },
    { name: 'distance', type: 'number', unit: 'km' },
    { name: 'duration_s', type: 'number' },
    { name: 'y', type: 'number' },
    { name: 'x', type: 'number' },
  ];
  const rows = [['2026-01-01T10:00:00Z', '1.2e1', '3.6e3', '35', '135']];
  for (const kind of ['route', 'map'])
    expect(runRows(rows, cols, 0, { kind, latitude: 'y', longitude: 'x', order_by: 'time' })).toBeUndefined();
  expect(runRows(rows, cols, 0)?.[0].pace).toBe(300);
  expect(
    runRows(
      rows,
      cols.map((c) => (c.name === 'distance' ? { ...c, type: 'string' } : c)),
      0,
    ),
  ).toBeUndefined();
});
test('only a visible page expands tracks and laps, and totals still include the last row', () => {
  const cols = [
    { name: 'time', type: 'datetime' },
    { name: 'distance', type: 'number', unit: 'km' },
    { name: 'duration_s', type: 'number' },
    { name: 'route', type: 'string' },
    { name: 'laps', type: 'string' },
  ];
  const rows = Array.from({ length: 21 }, (_, i) => [
    new Date(Date.UTC(2026, 0, 21 - i)).toISOString(),
    '1',
    '300',
    JSON.stringify([
      [135, i],
      [136, i],
    ]),
    '[{"distance_km":1,"duration_s":300}]',
  ]);
  const summaries = runRows(rows, cols, 0)!;
  expect(summaries.reduce((sum, r) => sum + r.seconds!, 0)).toBe(6300);
  expect(summaries.every((r) => !('segments' in r) && !('laps' in r))).toBe(true);
  expect(runPage(summaries, 0)).toHaveLength(20);
  const last = runPage(summaries, 1);
  expect(last).toHaveLength(1);
  expect(last[0].segments[0][0].lat).toBe(20);
  expect(last[0].laps[0].seconds).toBe(300);
});
test('incremental facet counts match one complete pass, including the last window and repeated tags', () => {
  const rows = catalog(
    Array.from(
      { length: 20000 },
      (_, i) =>
        ({
          id: String(i),
          title: 'book',
          tags: ['a', 'a', 'b' + i],
          type: 'work',
          raw: {},
          aliases: [],
        }) as unknown as Obj,
    ),
    true,
  );
  const filter = { ...emptyFilter, tags: ['b19999'] };
  const result = evaluate([], '', filter);
  for (let i = 0; i < rows.length; i += 512) appendMatches(result, evaluate(rows.slice(i, i + 512), '', filter));
  expect(result.counts.tags.get('a')).toBe(20000);
  expect(result.matches.map((r) => r.o.id)).toEqual(['19999']);
  expect(result.matches).toEqual(evaluate(rows, '', filter).matches);
});
test('vertical reflow keeps closing brackets and small kana off column starts', () => {
  const input = '春の「空」青いきゃべつ';
  const cols = verticalColumns(
    [{ kind: 'paragraph', inlines: [{ kind: 'text', text: input }], paragraphIndex: 0 }],
    4,
  )!;
  expect(cols.map((c) => c.text).join('')).toBe(input);
  expect(cols.every((c) => !/^[」ゃ]/.test(c.text))).toBe(true);
  expect(upright('第12章')).toBe('第\n12\n章');
  expect(upright('【山】')).toBe('︻\n山\n︼');
});
