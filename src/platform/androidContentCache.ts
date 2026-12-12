import type { CacheRequest, CachedRepresentation, RepositoryContentCache } from '../core/githubRepository';
import { GITHUB_RAW, GitHubError, safeEtag, validId } from '../core/githubTransport';
import type { RepositoryAccess } from '../core/session';
import { storageFailure as fail } from './sessionStorageCodec';

export interface AndroidCacheModule {
  reserveCache(account: number, repository: number, commit: string, blob: string, generation: number,
    deadline: number, size: number, writeTag: string | null): unknown;
  appendCache(ticket: number, wire: string): unknown;
  startCache(ticket: number): unknown;
  cacheResult(ticket: number): unknown;
  takeCache(ticket: number): unknown;
  cancelCache(ticket: number): void;
}

const chunkSize = 8192;
const limit = 10 * 1024 * 1024;
const sha = /^(?:[a-f0-9]{40}|[a-f0-9]{64})$/;
const hex = '0123456789abcdef';
const yieldToEvents = () => new Promise<void>(resolve => setTimeout(resolve, 4));

export function createAndroidContentCache(bridge: AndroidCacheModule): RepositoryContentCache {
  const required = ['reserveCache', 'appendCache', 'startCache', 'cacheResult', 'takeCache', 'cancelCache'] as const;
  if (required.some(method => typeof bridge[method] !== 'function')) return fail();

  async function run(key: string, permit: RepositoryAccess, request: CacheRequest | undefined,
    write?: CachedRepresentation): Promise<CachedRepresentation | null> {
    const signal = request?.signal;
    const check = () => {
      permit.assert();
      if (signal?.aborted) throw new GitHubError('cancelled');
    };
    check();
    const { accountId, repository: { id }, tokenGeneration } = permit;
    const [, , commit, blob] = key.split('/');
    const size = request?.size;
    const deadline = Math.floor(Math.min(permit.expiresAt ?? NaN, request?.deadline ?? Infinity));
    if (!validId(accountId) || !validId(id) || !validId(tokenGeneration) || !validId(deadline) ||
        !sha.test(commit) || !sha.test(blob) || key !== `${accountId}/${id}/${commit}/${blob}/${GITHUB_RAW}` ||
        size === undefined || !Number.isInteger(size) || size < 0 || size > limit ||
        (write !== undefined && (!safeEtag(write.etag) || write.bytes.length !== size))) return fail();

    let ticket: number | undefined;
    const abort = () => {
      if (ticket === undefined) return;
      const target = ticket;
      ticket = undefined;
      try { bridge.cancelCache(target); } catch { /* Native lease and lifecycle independently expire the ticket. */ }
    };
    permit.signal.addEventListener('abort', abort, { once: true });
    signal?.addEventListener('abort', abort, { once: true });
    try {
      const result = bridge.reserveCache(accountId, id, commit, blob, tokenGeneration, deadline, size, write ? `~${write.etag}` : null);
      if (result === 0) { check(); return null; } // No queue or alternate storage under pressure.
      if (!validId(result)) return fail();
      ticket = result;
      check();
      if (write) {
        for (let offset = 0; offset < size;) {
          const end = Math.min(offset + chunkSize, size);
          let wire = '~';
          for (; offset < end; offset++) {
            const value = write.bytes[offset];
            wire += hex[value >> 4] + hex[value & 15];
          }
          if (bridge.appendCache(ticket, wire) !== true) return fail();
          check();
          if (offset < size) await yieldToEvents();
          check();
        }
      }
      if (bridge.startCache(ticket) !== true) return fail();
      for (;;) {
        check();
        const status = bridge.cacheResult(ticket);
        check();
        if (status === null) { await yieldToEvents(); continue; }
        if (typeof status === 'boolean') {
          if (write || status === false) return null;
          return fail();
        }
        if (write || typeof status !== 'string' || status.length > 513 || !status.startsWith('~') || !safeEtag(status.slice(1))) return fail();
        const bytes = new Uint8Array(size);
        for (let offset = 0; offset < size;) {
          const wire = bridge.takeCache(ticket);
          const count = Math.min(chunkSize, size - offset);
          if (typeof wire !== 'string' || wire.length !== count * 2 + 1 || !/^~[0-9a-f]+$/.test(wire)) return fail();
          for (let i = 0; i < count; i++, offset++) bytes[offset] = 16 * hex.indexOf(wire[1 + 2 * i]) + hex.indexOf(wire[2 + 2 * i]);
          check();
          if (offset < size) await yieldToEvents();
          check();
        }
        return { etag: status.slice(1), bytes };
      }
    } catch (error) {
      check();
      if (error instanceof GitHubError) throw error;
      return fail();
    } finally {
      abort(); // Also releases a successfully delivered result.
      permit.signal.removeEventListener('abort', abort);
      signal?.removeEventListener('abort', abort);
    }
  }
  return {
    read: (key, permit, request) => run(key, permit, request),
    async write(key, value, permit, request) { await run(key, permit, request, value); },
  };
}
