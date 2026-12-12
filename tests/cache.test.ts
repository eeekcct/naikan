import { expect, test } from 'bun:test';
import { planCacheWrite } from '../src/core/cache-budget';

const item = (id: string, bytes: number, lastUsed: number) => ({ id, bytes, lastUsed });
const entries = [item('newer', 25, 2), item('older', 25, 1), item('reading', 30, 0)];
const limits = { limit: 100, reserved: 10, free: 80, minimumFree: 10, incoming: 30 };
test('reserves peak allocation including fixed data and evicts oldest first', () => {
  expect(planCacheWrite(entries, new Set(['reading']), limits)).toEqual({ kind: 'ready', evict: ['older'] });
});
test('low disk space may require multiple evictions before a write', () => {
  expect(planCacheWrite(entries, new Set(['reading']), { ...limits, free: 0 })).toEqual({ kind: 'ready', evict: ['older', 'newer'] });
});
test('does not propose partial eviction when protected content makes the write impossible', () => {
  expect(planCacheWrite(entries, new Set(['reading', 'older']), { ...limits, free: 0 })).toEqual({ kind: 'blocked' });
});
test('rejects invalid accounting and writes larger than the total cap', () => {
  expect(() => planCacheWrite(entries, new Set(), { ...limits, reserved: -1 })).toThrow();
  expect(() => planCacheWrite([entries[0], entries[0]], new Set(), limits)).toThrow();
  expect(planCacheWrite(entries, new Set(), { ...limits, incoming: 101 })).toEqual({ kind: 'blocked' });
});
