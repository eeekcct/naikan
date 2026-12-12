import { createContentCacheStore, type ContentCacheBackend } from '../integration/content-cache-store';
import type { ReadingPersistence } from '../integration/reading-persistence';
import { createAndroidSessionStorage, type AndroidPrivateStoragePort } from '../platform/androidSessionStorage';
import { createNativeApplication, type NativeApplicationPorts } from './native-runtime';

export interface AndroidStorageCandidateOwner extends AndroidPrivateStoragePort {
  readonly reading: ReadingPersistence;
  readonly cache: ContentCacheBackend;
}

type CandidatePorts = Pick<NativeApplicationPorts, 'fetch' | 'clock' | 'lifecycle' | 'openBrowser'>;

/**
 * Validation composition only; not imported by the release root. Use one owner whose
 * durable journal, purge and independently verified absence include both supplied
 * stores (even their unindexed and staged files). Its process-wide close capability
 * is required before admitting the owner. No platform fallback is supplied.
 */
export function createAndroidStorageCandidate(owner: AndroidStorageCandidateOwner, ports: CandidatePorts) {
  const sessionStorage = createAndroidSessionStorage(owner);
  return createNativeApplication({ ...ports, sessionStorage,
    readingStore: owner.reading, contentCache: createContentCacheStore(owner.cache) });
}