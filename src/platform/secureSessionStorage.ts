import type {PurgeMarker, SessionRecord, SessionStorage} from '../core/session';
import {checkRecordSize as checkSize, safeMarker, safeRecord, sameMarker, storageFailure as fail} from './sessionStorageCodec';

/** Each set/remove must acknowledge a durable operation on one item or throw. */
export interface SecureStoreRecords {
  get(key: string): Promise<string | null>;
  set(key: string, value: string): Promise<void>;
  remove(key: string): Promise<void>;
}

export interface InstallBoundary {
  /** Install-local, durable and excluded from backup/transfer. Never store this in Keychain. */
  hasStamp(): Promise<boolean>;
  writeStamp(): Promise<void>;
  /** Reliable native lock state; AppState alone is not a device lock check. */
  isUnlocked(): Promise<boolean>;
}

export interface PrivateDataPurger {
  /** Idempotently remove all data in scope, including caches, progress, journals and temporary files. */
  purge(marker: PurgeMarker): Promise<void>;
  /** Check the actual backing stores, not an in-memory index or a success flag from purge(). */
  verify(marker: PurgeMarker): Promise<boolean>;
  purgeInstallation(): Promise<void>;
  verifyInstallation(): Promise<boolean>;
}

const SESSION_KEY = 'naikan.session.v1';
const PURGE_KEY = 'naikan.purge.v1';

/** Create exactly one owner per app process (no concurrent independent writers). */
export function createSecureSessionStorage(records: SecureStoreRecords, install: InstallBoundary, data: PrivateDataPurger): SessionStorage {
  let queue: Promise<unknown> = Promise.resolve();
  let verifiedMarker: PurgeMarker | undefined;
  const unlocked = async () => { if (await install.isUnlocked() !== true) fail(); };
  const read = async <T>(key: string, decode: (value: unknown) => T): Promise<T | null> => {
    const value = await records.get(key);
    if (value === null) return null;
    checkSize(value);
    return decode(JSON.parse(value) as unknown);
  };
  const write = async (key: string, value: SessionRecord | PurgeMarker) => {
    const json = JSON.stringify(value);
    checkSize(json);
    await unlocked();
    await records.set(key, json);
    if (await records.get(key) !== json) fail();
  };
  const remove = async (key: string) => {
    await unlocked();
    await records.remove(key);
    if (await records.get(key) !== null) fail();
  };
  const serial = <T>(operation: () => Promise<T>): Promise<T> => {
    const task = queue.then(async () => {
      try {
        await unlocked();
        const stamped = await install.hasStamp();
        if (stamped !== true) {
          if (stamped !== false) fail();
          verifiedMarker = undefined;
          // iOS Keychain records may outlive an uninstall. Remove them before any restore.
          await remove(SESSION_KEY);
          await data.purgeInstallation();
          if (await data.verifyInstallation() !== true) fail();
          await remove(PURGE_KEY);
          await unlocked();
          await install.writeStamp();
          if (await install.hasStamp() !== true) fail();
        }
        await unlocked();
        const result = await operation();
        await unlocked();
        return result;
      } catch { return fail(); }
    });
    queue = task.catch(() => {});
    return task;
  };
  const session = () => read(SESSION_KEY, safeRecord);
  const journal = () => read(PURGE_KEY, safeMarker);
  const requireJournal = async (marker: PurgeMarker) => {
    if (!sameMarker(await journal(), marker)) fail();
  };
  return {
    readSession: () => serial(session),
    writeSession: record => serial(async () => {
      const next = safeRecord(record);
      // The core may write a credential-free tombstone as a fallback when journal persistence fails.
      if (next.phase !== 'purging' && await journal()) fail();
      await write(SESSION_KEY, next);
    }),
    readPurge: () => serial(journal),
    writePurge: marker => serial(async () => {
      const next = safeMarker(marker);
      const pending = await journal();
      if (pending && !sameMarker(pending, next) && (pending.accountId !== next.accountId || next.repositoryId !== undefined)) fail();
      verifiedMarker = undefined;
      await write(PURGE_KEY, next);
    }),
    clearPurge: () => serial(async () => {
      const marker = await journal();
      if (!marker) return;
      if (!verifiedMarker || !sameMarker(marker, verifiedMarker)) fail();
      verifiedMarker = undefined;
      await remove(PURGE_KEY);
    }),
    purgeData: marker => serial(async () => {
      const target = safeMarker(marker);
      await requireJournal(target);
      verifiedMarker = undefined;
      if (target.repositoryId === undefined && (await session())?.accountId === target.accountId) await remove(SESSION_KEY);
      await unlocked();
      await data.purge(target);
    }),
    verifyPurged: marker => serial(async () => {
      const target = safeMarker(marker);
      await requireJournal(target);
      verifiedMarker = undefined;
      if (target.repositoryId === undefined && (await session())?.accountId === target.accountId) return false;
      if (await data.verify(target) !== true) return false;
      verifiedMarker = target;
      return true;
    }),
  };
}