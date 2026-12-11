import type {PurgeMarker, SessionStorage} from '../core/session';
import {GitHubError} from '../core/githubTransport';
import {checkRecordSize, safeMarker, safeRecord, sameMarker, storageFailure as fail} from './sessionStorageCodec';

/** Unregistered Android 13+ storage seam. Results are checked at the JS trust boundary. */
export interface AndroidPrivateStoragePort {
  /** Native secure-device/credential-protected/unlocked check, never AppState alone. */
  isUnlocked(): Promise<unknown>;
  /** One bounded ASCII session record or null. Native checks lock and purge denial before access. */
  readSession(): Promise<unknown>;
  writeSession(record: string): Promise<unknown>;
  /** null only for acknowledged absence; [accountId, repositoryId], with 0 meaning account-wide. */
  readPendingPurge(): Promise<unknown>;
  /** Synchronously close every owner in this process for the store, before I/O. True only after closure. */
  closeForLogout(accountId: number): boolean;
  /** An exact retained scope, or null when native cannot name one. Never an admission check. */
  readPurgeRecovery?(): Promise<unknown>;
  /** Owns durable denial fence and same-scope or same-account widening policy. No JS fallback. */
  beginPurge(accountId: number, repositoryId: number): Promise<unknown>;
  finishPurge(): Promise<unknown>;
  verifyPurge(): Promise<unknown>;
  /** Checks actual absence and a fresh native verification before durable removal of intent. */
  clearPurge(): Promise<unknown>;
}

/**
 * Inject one serialized native owner per process. Native must enforce lock/crypto policy inside
 * each operation and acknowledge durable mutations with literal true. It owns initialization,
 * installation reset, and re-sync after unacknowledged I/O; JS cannot establish durability.
 * Do not supply this adapter to the release root with the fixture's incomplete purge coverage.
 */
export function createAndroidSessionStorage(native: AndroidPrivateStoragePort): SessionStorage {
  const closeForLogout = native.closeForLogout;
  if (typeof closeForLogout !== 'function') return fail();
  let queue: Promise<unknown> = Promise.resolve();
  let verified: PurgeMarker | undefined;
  // This is only a same-instance retry hint, never durable evidence or an access grant.
  let interruptedClear: PurgeMarker | undefined;
  const unlocked = async () => { if (await native.isUnlocked() !== true) fail(); };
  const acknowledge = (result: unknown) => { if (result !== true) fail(); };
  const serial = <T>(operation: () => Promise<T>, confirmed?: () => void, distinguishInitialLock = false): Promise<T> => {
    const task = queue.then(async () => {
      let lockedBeforeRead = false;
      try {
        const initial = await native.isUnlocked();
        lockedBeforeRead = distinguishInitialLock && initial === false;
        if (initial !== true) fail();
        const result = await operation();
        await unlocked();
        confirmed?.();
        return result;
      } catch {
        verified = undefined;
        // Only an explicit lock before reading the journal is a reversible precondition.
        if (lockedBeforeRead) throw new GitHubError('locked');
        return fail();
      }
    });
    queue = task.catch(() => {});
    return task;
  };
  const markerFromWire = (wire: unknown) => {
    if (wire === null) return null;
    if (!Array.isArray(wire) || wire.length !== 2) return fail();
    const [accountId, repositoryId] = wire;
    if (repositoryId === undefined) return fail();
    return safeMarker({accountId, repositoryId: repositoryId === 0 ? undefined : repositoryId});
  };
  const journal = async () => markerFromWire(await native.readPendingPurge());
  const requireJournal = async (target: PurgeMarker) => {
    if (!sameMarker(await journal(), target)) fail();
  };
  return {
    closeForLogout: ({accountId}) => {
      acknowledge(closeForLogout.call(native, safeMarker({accountId}).accountId));
    },
    readPurgeRecovery: () => serial(async () => native.readPurgeRecovery ? markerFromWire(await native.readPurgeRecovery()) : null),
    readPurge: () => serial(journal, undefined, true),
    readSession: () => serial(async () => {
      if (await journal()) return fail();
      const record = await native.readSession();
      if (record === null) return null;
      if (typeof record !== 'string') return fail();
      checkRecordSize(record);
      return safeRecord(JSON.parse(record) as unknown);
    }),
    writeSession: record => serial(async () => {
      const value = JSON.stringify(safeRecord(record));
      checkRecordSize(value);
      if (await journal()) return fail();
      acknowledge(await native.writeSession(value));
    }),
    writePurge: marker => serial(async () => {
      verified = undefined;
      const {accountId, repositoryId} = safeMarker(marker);
      // Do not pre-read the journal: the native widening path must fence an unreadable old scope.
      acknowledge(await native.beginPurge(accountId, repositoryId ?? 0));
    }),
    purgeData: marker => serial(async () => {
      verified = undefined;
      await requireJournal(safeMarker(marker));
      acknowledge(await native.finishPurge());
    }),
    verifyPurged: marker => serial(async () => {
      verified = undefined;
      const target = safeMarker(marker);
      await requireJournal(target);
      const result = await native.verifyPurge();
      if (result === false) return false;
      acknowledge(result);
      verified = target;
      return true;
    }),
    clearPurge: () => serial(async () => {
      const target = verified;
      verified = undefined;
      if (!target) return fail();
      await requireJournal(target);
      interruptedClear = target;
      acknowledge(await native.clearPurge());
    }, () => {
      interruptedClear = undefined;
    }),
    rearmInterruptedClear: marker => serial(async () => {
      if (!interruptedClear) return false;
      const target = safeMarker(marker);
      if (!sameMarker(interruptedClear, target)) return fail();
      verified = undefined;
      acknowledge(await native.beginPurge(target.accountId, target.repositoryId ?? 0));
      return true;
    }),
  };
}
