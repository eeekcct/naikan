import type { View as Spec } from './model';
import type { Column } from './dataset';
import { geographicRows, type Point } from './geographic';
import { timeGroup } from './activity';
export const trackColumns: Column[] = [
  { name: 'time', type: 'datetime' },
  { name: 'latitude', type: 'number' },
  { name: 'longitude', type: 'number' },
  { name: 'distance_km', type: 'number', unit: 'km' },
  { name: 'pace', type: 'number', unit: 's/km' },
  { name: 'pulse', type: 'number', unit: 'bpm' },
  { name: 'elevation', type: 'number', unit: 'm' },
];
export const trackView = { kind: 'route', latitude: 'latitude', longitude: 'longitude', order_by: 'time' };
function number(value: unknown) {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (
    typeof value === 'string' &&
    /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$/.test(value) &&
    Number.isFinite(Number(value))
  )
    return Number(value);
}
const positive = (v: unknown) => {
  const n = number(v);
  return n !== undefined && n >= 0 ? n : undefined;
};
export function clock(seconds?: number) {
  if (seconds === undefined || !Number.isFinite(seconds) || seconds < 0) return '—';
  const n = Math.round(seconds),
    pad = (x: number) => String(x).padStart(2, '0');
  return (n >= 3600 ? Math.floor(n / 3600) + ':' : '') + pad(Math.floor(n / 60) % 60) + ':' + pad(n % 60);
}
export function decodeTrack(text: string) {
  const empty = { segments: [] as Point[][], samples: [] as string[][] };
  if (!text || text.length > 16384) return empty;
  try {
    const raw = JSON.parse(text);
    const rows = raw?.type === 'LineString' ? raw.coordinates : raw;
    if (!Array.isArray(rows) || rows.length > 2000) return empty;
    const samples = rows.map((p) =>
      [
        typeof p?.time === 'string' ? p.time : '',
        number(Array.isArray(p) ? p[1] : p?.latitude),
        number(Array.isArray(p) ? p[0] : p?.longitude),
        positive(p?.distance_km),
        positive(p?.pace),
        positive(p?.pulse),
        number(p?.elevation),
      ].map((x) => String(x ?? '')),
    );
    const timed = samples.every((p) => /(?:Z|[+-]\d\d:\d\d)$/.test(p[0]) && Number.isFinite(Date.parse(p[0])));
    const { segments } = geographicRows(samples, trackColumns, timed ? trackView : { ...trackView, kind: 'map' });
    return { samples: timed ? samples : [], segments };
  } catch {
    return empty;
  }
}
function splits(text: string) {
  try {
    const a = JSON.parse(text);
    if (Array.isArray(a) && a.length <= 200)
      return a.flatMap((x) => {
        const km = positive(x?.distance_km),
          seconds = positive(x?.duration_s);
        return km && seconds !== undefined ? [{ km, seconds }] : [];
      });
  } catch {}
  return [];
}
// Explicit map/route views describe the rows themselves, which may be samples of a single track.
export function runDistanceColumn(columns: Column[], time: number, geo?: Spec) {
  if (
    geo ||
    columns[time]?.type !== 'datetime' ||
    !columns.some((c) => ['duration_s', 'route', 'laps'].includes(c.name))
  )
    return -1;
  return columns.findIndex(
    (c) =>
      ['distance', 'distance_km', 'distance_m'].includes(c.name) &&
      ['km', 'm'].includes(c.unit ?? '') &&
      ['integer', 'number'].includes(c.type),
  );
}

export function runRows(rows: string[][], columns: Column[], time: number, geo?: Spec) {
  const distance = runDistanceColumn(columns, time, geo);
  if (distance < 0) return;
  const fields = new Map(columns.map((c, i) => [c.name, i]));
  return rows
    .map((r) => {
      const get = (key: string) => r[fields.get(key) ?? -1] ?? '';
      const seconds = positive(get('duration_s')),
        d = positive(r[distance]),
        km = d === undefined ? undefined : d / (columns[distance].unit === 'm' ? 1000 : 1);
      const pace = km && seconds !== undefined ? seconds / km : undefined;
      return {
        date: timeGroup(r[time], 'year') ? new Date(r[time]).toISOString().slice(0, 10) : '—',
        time: Date.parse(r[time]) || 0,
        name: get('name'),
        km,
        seconds,
        pace,
        pulse: positive(get('avg_heart_rate')),
        gain: positive(get('elevation_gain_m')),
        memo: get('memo'),
        lapText: get('laps'),
        routeText: get('route'),
      };
    })
    .sort((a, b) => b.time - a.time);
}
export type RunSummary = NonNullable<ReturnType<typeof runRows>>[number];
export const runPageSize = 20;
// Parsing the entire period's JSON expands a small CSV into hundreds of thousands of points.
export function runPage(runs: RunSummary[], page: number) {
  return runs.slice(page * runPageSize, (page + 1) * runPageSize).map(({ lapText, routeText, ...summary }) => ({
    ...summary,
    laps: lapText ? splits(lapText) : [],
    ...decodeTrack(routeText),
  }));
}
export type Run = ReturnType<typeof runPage>[number];
