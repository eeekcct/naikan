import { clipSegment } from './geographic';

type Line = number[][];
export type Extent = [number, number, number, number];
export type Region = { name: string; credit: string; lines: Line[] };
export const fileLimit = 1024 * 1024,
  storageLimit = 2 * fileLimit;
export const sizeOf = (v: unknown) => new TextEncoder().encode(JSON.stringify(v)).length;
export function readLines(value: unknown) {
  const lines: Line[] = [];
  let count = 0;
  function add(line: unknown) {
    if (!Array.isArray(line) || line.length < 2 || (count += line.length) > 24000) throw Error('Line size');
    lines.push(
      line.map((pair) => {
        if (
          !Array.isArray(pair) ||
          !Number.isFinite(pair[0]) ||
          !Number.isFinite(pair[1]) ||
          Math.abs(pair[0]) > 180 ||
          Math.abs(pair[1]) > 90
        )
          throw Error('Coordinates');
        return [pair[0], pair[1]];
      }),
    );
  }
  function parse(obj: unknown, level = 0) {
    if (level > 5 || !obj || typeof obj !== 'object') throw Error('Geometry');
    const { type, coordinates, features, geometry, geometries } = obj as Record<string, unknown>;
    if (type === 'FeatureCollection' && Array.isArray(features)) features.forEach((f) => parse(f, level + 1));
    else if (type === 'Feature' && geometry) parse(geometry, level + 1);
    else if (type === 'GeometryCollection' && Array.isArray(geometries))
      geometries.forEach((g) => parse(g, level + 1));
    else if (type === 'LineString') add(coordinates);
    else if ((type === 'MultiLineString' || type === 'Polygon') && Array.isArray(coordinates))
      coordinates.forEach(add);
    else if (type === 'MultiPolygon' && Array.isArray(coordinates))
      coordinates.forEach((p) => {
        if (!Array.isArray(p)) throw Error('Polygon');
        p.forEach(add);
      });
  }
  parse(value);
  if (!lines.length) throw Error('No linework');
  return lines;
}
export function bounds(lines: Line[]): Extent {
  const e: Extent = [180, 90, -180, -90];
  for (const line of lines)
    for (const [x, y] of line) {
      e[0] = Math.min(e[0], x);
      e[1] = Math.min(e[1], y);
      e[2] = Math.max(e[2], x);
      e[3] = Math.max(e[3], y);
    }
  return e;
}
export function crop(lines: Line[], [w, s, e, n]: Extent) {
  if (![w, s, e, n].every(Number.isFinite) || w > e || s > n || w < -180 || s < -90 || e > 180 || n > 90)
    return [];
  const result: Line[] = [];
  for (const line of lines) {
    let tail: Line = [];
    for (let i = 1; i < line.length; i++) {
      const [x, y] = line[i - 1],
        [u, v] = line[i];
      if (Math.abs(u - x) > 180) {
        tail = [];
        continue;
      }
      const pair = clipSegment({ x: x - w, y: y - s }, { x: u - w, y: v - s }, e - w, n - s);
      if (!pair) {
        tail = [];
        continue;
      }
      const [[a, b], [c, d]] = pair.map((p) => [
        Math.min(e, Math.max(w, p.x + w)),
        Math.min(n, Math.max(s, p.y + s)),
      ]);
      if (a === c && b === d) continue;
      const prev = tail.at(-1);
      if (!prev || Math.abs(prev[0] - a) > 1e-10 || Math.abs(prev[1] - b) > 1e-10) {
        tail = [[a, b]];
        result.push(tail);
      }
      tail.push([c, d]);
    }
  }
  return result;
}
export function regions(raw: string): Region[] {
  if (raw.length > storageLimit) throw Error('Too large');
  const data = JSON.parse(raw);
  if (!Array.isArray(data) || data.length > 12 || sizeOf(data) > storageLimit) throw Error('Capacity');
  return data.map((m) => {
    if (
      typeof m.name !== 'string' ||
      !m.name.trim() ||
      m.name.length > 60 ||
      typeof m.credit !== 'string' ||
      !m.credit.trim() ||
      m.credit.length > 240
    )
      throw Error('Label');
    return { name: m.name, credit: m.credit, lines: readLines({ type: 'MultiLineString', coordinates: m.lines }) };
  });
}
