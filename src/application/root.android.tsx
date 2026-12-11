import { requireOptionalNativeModule } from 'expo';
import { openBrowserAsync } from 'expo-web-browser';
import type { ReactNode } from 'react';
import { DEVICE_VERIFICATION_URL } from '../core/githubDevice';
import { GitHubError } from '../core/githubTransport';
import type { AndroidGitHubModule } from '../platform/androidGitHubNetwork';
import { bindAndroidLifecycle } from '../platform/androidLifecycle';
import { bindAndroidPrivateStorage, type AndroidPrivateStorageModule } from '../platform/androidPrivateStorageBridge';
import { composeAndroidApplication } from './android-release';
import { NativeApplicationProvider } from './native-provider';

export { ApplicationNavigator } from './navigation.native';

// Release-source stop: no build/env setting or user action can look up or use the ports.
const release = composeAndroidApplication('disabled', () => {
  const storage = requireOptionalNativeModule<AndroidPrivateStorageModule>('NaikanPrivateStorage');
  const network = requireOptionalNativeModule<AndroidGitHubModule>('NaikanGitHubNetwork');
  return {
    network: network ?? undefined,
    owner: storage ? bindAndroidPrivateStorage(storage) : undefined,
    lifecycle: storage ? bindAndroidLifecycle(storage) : undefined,
    clock: storage && typeof storage.elapsedRealtime === 'function' ? {
      now: () => {
        const elapsed = storage.elapsedRealtime();
        if (!Number.isSafeInteger(elapsed) || elapsed < 0) throw new GitHubError('unsupported');
        return elapsed;
      },
      wallNow: Date.now,
      after(ms, callback) {
        const timer = setTimeout(callback, ms);
        return () => clearTimeout(timer);
      },
    } : undefined,
    async openBrowser(url) {
      if (url !== DEVICE_VERIFICATION_URL) throw new GitHubError('invalid');
      await openBrowserAsync(url);
    },
  };
});

export function ApplicationProvider({ children }: { children: ReactNode }) {
  return <NativeApplicationProvider application={release}>{children}</NativeApplicationProvider>;
}