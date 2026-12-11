import type { RepositoryContentCache } from '../core/githubRepository';
import type { ReadingPersistence } from '../integration/reading-persistence';
import { createAndroidGitHubBackend, type AndroidGitHubModule } from '../platform/androidGitHubNetwork';
import { createAndroidSessionStorage, type AndroidPrivateStoragePort } from '../platform/androidSessionStorage';
import { createGitHubFetch } from '../platform/githubFetchAdapter';
import { createNativeApplication, type NativeApplication, type NativeApplicationPorts, type NativeState } from './native-runtime';

/** All persistence must share the journal, closure and verified-purge owner. */
export interface AndroidReleaseOwner extends AndroidPrivateStoragePort {
  readPurgeRecovery(): Promise<unknown>;
  readonly reading: ReadingPersistence;
  readonly cache: RepositoryContentCache;
}

export interface AndroidReleaseBindings extends Pick<NativeApplicationPorts, 'clock' | 'lifecycle' | 'openBrowser'> {
  readonly network: AndroidGitHubModule;
  readonly owner: AndroidReleaseOwner;
}

type CandidateBindings = Omit<Partial<AndroidReleaseBindings>, 'owner'> & {
  owner?: AndroidPrivateStoragePort & Partial<Pick<AndroidReleaseOwner, 'reading' | 'cache'>>;
};

export function allowPrivateRoutes(state: NativeState): boolean {
  return state === 'authorized' || state === 'empty';
}

function hasMethods(value: unknown, methods: readonly string[]): boolean {
  return value !== null && typeof value === 'object' && methods.every(name => typeof Reflect.get(value, name) === 'function');
}

/** The release caller owns admission. The injectable reviewed branch is exercised offline. */
export function composeAndroidApplication(
  admission: 'disabled' | 'reviewed',
  load: () => CandidateBindings,
): NativeApplication {
  if (admission !== 'reviewed') return createNativeApplication();
  try {
    const { network, owner, clock, lifecycle, openBrowser } = load();
    if (!network || !owner?.reading || !owner.cache || !clock || !lifecycle || typeof openBrowser !== 'function' ||
        !hasMethods(network, ['open', 'start', 'take', 'finish', 'abort']) ||
        !hasMethods(clock, ['now', 'wallNow', 'after']) || !hasMethods(lifecycle, ['isActive', 'subscribe']) ||
        !hasMethods(owner, ['isUnlocked', 'readPendingPurge', 'readPurgeRecovery', 'readSession', 'writeSession',
          'closeForLogout', 'beginPurge', 'finishPurge', 'verifyPurge', 'clearPurge']) ||
        !hasMethods(owner.reading, ['loadPositions', 'savePosition', 'loadSize', 'saveSize']) ||
        !hasMethods(owner.cache, ['read', 'write'])) return createNativeApplication();
    return createNativeApplication({
      fetch: createGitHubFetch({ kind: 'verified', fetch: createAndroidGitHubBackend(network) }),
      sessionStorage: createAndroidSessionStorage(owner), readingStore: owner.reading, contentCache: owner.cache,
      clock, lifecycle, openBrowser,
    });
  } catch {
    // No raw native errors or substitute transport/storage on an incomplete application.
    return createNativeApplication();
  }
}
