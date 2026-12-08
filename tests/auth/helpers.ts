export function clock() {
  let now = 0;
  const timers = new Map<() => void, number>();
  return {
    now: () => now,
    wallNow: () => 1_800_000_000_000 + now,
    after(ms: number, fn: () => void) { timers.set(fn, now + ms); return () => { timers.delete(fn); }; },
    advance(ms: number) {
      now += ms;
      for (const [fn, at] of [...timers]) if (at <= now && timers.delete(fn)) fn();
    },
  };
}
export const json = (value: unknown, init?: ResponseInit) => Response.json(value, init);
export function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>(r => { resolve = r; });
  return {resolve, promise};
}
