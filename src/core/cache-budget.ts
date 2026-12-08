export const CONTENT_CACHE_LIMIT = 100 * 1024 * 1024;
export interface CacheEntry { readonly id: string; readonly bytes: number; readonly lastUsed: number }
export interface CacheBudget { readonly limit: number; readonly reserved: number; readonly free: number; readonly minimumFree: number; readonly incoming: number }
export type CacheWritePlan = { readonly kind: 'ready'; readonly evict: readonly string[] } | { readonly kind: 'blocked' };

/** Compute peak allocation before writing. Caller serializes reservation/eviction/write. */
export function planCacheWrite(entries: readonly CacheEntry[], protectedIds: ReadonlySet<string>, budget: CacheBudget): CacheWritePlan {
  const size = (value: number) => Number.isSafeInteger(value) && value >= 0;
  if (!Object.values(budget).every(size)) throw new RangeError('Invalid cache budget');
  const seen = new Set<string>();
  let bytes = budget.reserved;
  for (const entry of entries) {
    if (!entry.id || seen.has(entry.id) || !size(entry.bytes) || !size(entry.lastUsed)) throw new RangeError('Invalid cache entry');
    seen.add(entry.id);
    bytes += entry.bytes;
    if (!size(bytes)) throw new RangeError('Invalid cache total');
  }
  if (budget.incoming > budget.limit || budget.reserved > budget.limit - budget.incoming) return { kind: 'blocked' };
  let needed = Math.max(0, bytes - (budget.limit - budget.incoming), budget.minimumFree - (budget.free - budget.incoming));
  const evict: string[] = [];
  const candidates = entries.filter(entry => entry.bytes > 0 && !protectedIds.has(entry.id)).sort((a, b) => a.lastUsed - b.lastUsed || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  for (const entry of candidates) {
    if (needed <= 0) break;
    needed -= entry.bytes;
    evict.push(entry.id);
  }
  return needed > 0 ? { kind: 'blocked' } : { kind: 'ready', evict };
}
