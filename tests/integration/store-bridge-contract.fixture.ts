// Offline contract fixture only. No production entry points, persistence or platform APIs.
export type Scope = Readonly<{accountId: number; repositoryId: number}>;
export type Lease = Scope & Readonly<{generation: number; expiresAt: number}>;
export interface StorePort {
  // The owner checks its own lease at dispatch and again before handing off a read
  // or publishing a mutation. Save stores only the fixed fixture value.
  read(lease: Lease): Promise<unknown>;
  save(lease: Lease): Promise<unknown>;
  beginPurge(scope: Scope): Promise<unknown>;
  finishPurge(scope: Scope): Promise<unknown>;
  verifyPurge(scope: Scope): Promise<unknown>;
  clearPurge(scope: Scope): Promise<unknown>;
}

type View = {kind: 'closed' | 'ready' | 'miss' | 'saved'} | {kind: 'body'; value: 'fixture-body'};
const positiveId = (value: number) => Number.isSafeInteger(value) && value > 0;

export function createFixtureBridge(owner: StorePort, now: () => number) {
  let current: Lease | undefined;
  let generation = 0;
  let pending: Scope | undefined;
  let recovering = false;
  let view: View = {kind: 'closed'};
  const live = (lease: Lease | undefined): lease is Lease => lease !== undefined && lease === current && now() < lease.expiresAt;

  function lock() { current = undefined; view = {kind: 'closed'}; }

  async function retryPurge(): Promise<boolean> {
    const target = pending;
    if (!target || recovering) return false;
    recovering = true;
    try {
      // Same owner and exact target. No ordinary journal-read prerequisite:
      // begin owns resync and re-arm, and must never mistake uncertainty for absence.
      if (await owner.beginPurge(target) !== true || await owner.finishPurge(target) !== true ||
          await owner.verifyPurge(target) !== true || await owner.clearPurge(target) !== true) return false;
      pending = undefined;
      return true;
    } catch { return false; }
    finally { recovering = false; }
  }

  async function perform(operation: 'read' | 'save'): Promise<boolean> {
    const lease = current;
    if (!live(lease)) return false;
    try {
      const wire = await owner[operation](lease);
      if (!live(lease) || typeof wire !== 'object' || wire === null ||
          !('accountId' in wire) || wire.accountId !== lease.accountId ||
          !('repositoryId' in wire) || wire.repositoryId !== lease.repositoryId ||
          !('generation' in wire) || wire.generation !== lease.generation || !('value' in wire)) return false;
      const value = wire.value;
      // No asynchronous gap between the final lease check and fixture view publication.
      if (!live(lease)) return false;
      if (operation === 'save' && value === true) view = {kind: 'saved'};
      else if (operation === 'read' && value === null) view = {kind: 'miss'};
      else if (operation === 'read' && value === 'fixture-body') view = {kind: 'body', value};
      else return false;
      return true;
    } catch { return false; }
  }

  return {
    grant(lease: Lease) {
      if (pending || !positiveId(lease.accountId) || !positiveId(lease.repositoryId) || !positiveId(lease.generation) ||
          lease.generation <= generation || !Number.isSafeInteger(lease.expiresAt) || lease.expiresAt <= now()) return false;
      generation = lease.generation;
      current = Object.freeze({...lease});
      view = {kind: 'ready'};
      return true;
    },
    lock,
    async purge() {
      if (!live(current) || pending) return false;
      const {accountId, repositoryId} = current;
      pending = Object.freeze({accountId, repositoryId});
      lock();
      return retryPurge();
    },
    retryPurge,
    snapshot(): View { return live(current) ? {...view} : {kind: 'closed'}; },
    read: () => perform('read'),
    save: () => perform('save'),
  };
}
