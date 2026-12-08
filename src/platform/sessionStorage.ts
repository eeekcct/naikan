import {GitHubError} from '../core/githubTransport';
import type {SessionStorage} from '../core/session';
import type {InstallBoundary, PrivateDataPurger} from './secureSessionStorage';

// Generic resolution (Web and tooling) never imports Expo SecureStore.
export function createNativeSessionStorage(_install: InstallBoundary, _data: PrivateDataPurger): SessionStorage {
  const unavailable = async (): Promise<never> => { throw new GitHubError('unsupported'); };
  return {readSession: unavailable, writeSession: unavailable, readPurge: unavailable,
    writePurge: unavailable, clearPurge: unavailable, purgeData: unavailable, verifyPurged: unavailable};
}
