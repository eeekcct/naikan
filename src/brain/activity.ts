import {localDay} from './instant';
import type { Column } from './dataset';
import type { Point } from './geographic';
export type Range = 'all' | 'week' | 'month' | 'year';
export function timeGroup(value: string, range: Range) {
  const day=localDay(value);
  const d = new Date(day);
  if (!Number.isFinite(d.getTime())) return '';
  if (range === 'all') return 'all';
  if (range === 'week') d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7));
  return d.toISOString().slice(0, range === 'week' ? 10 : range === 'month' ? 7 : 4);
}
export function seriesFields(columns: Column[], rows: string[][], except: unknown[]) {
  return columns.flatMap((c, i) =>
    !except.includes(c.name) &&
    ['integer', 'number'].includes(c.type) &&
    rows.some((r) => r[i] !== '' && Number.isFinite(Number(r[i])))
      ? [i]
      : [],
  );
}
export function routeAxis(segments: Point[][], rows: string[][], columns: Column[]) {
  const points = segments.flat(),
    index = columns.findIndex(
      (c) =>
        /^(distance|distance_km|distance_m|distance_meters|distance_metres)$/i.test(c.name) &&
        ['integer', 'number'].includes(c.type),
    );
  const values = points.map((p) => (index < 0 || !rows[p.row][index] ? NaN : Number(rows[p.row][index])));
  const distance =
    values.length > 1 &&
    values[0] < values[values.length - 1] &&
    values.every((v, i) => Number.isFinite(v) && v >= 0 && (!i || v >= values[i - 1]));
  const axis = distance ? values : points.map((_, i) => i);
  return { points, axis, distance: distance ? index : -1 };
}
export function nearest(axis: number[], fraction: number) {
  const value = axis[0] + Math.max(0, Math.min(1, fraction)) * (axis[axis.length - 1] - axis[0]);
  let best = 0;
  for (let i = 1; i < axis.length; i++) if (Math.abs(axis[i] - value) < Math.abs(axis[best] - value)) best = i;
  return best;
}
