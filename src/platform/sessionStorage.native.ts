import * as SecureStore from 'expo-secure-store';
import {Platform} from 'react-native';
import {GitHubError} from '../core/githubTransport';
import type {SessionStorage} from '../core/session';
import {createSecureSessionStorage, type InstallBoundary, type PrivateDataPurger} from './secureSessionStorage';

export function createNativeSessionStorage(install: InstallBoundary, data: PrivateDataPurger): SessionStorage {
  const options: SecureStore.SecureStoreOptions = {
    keychainService: 'naikan.credentials.v1',
    keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY,
    requireAuthentication: false,
  };
  const requireAvailable = async () => {
    // The SDK 58 Android write path discards SharedPreferences.commit()'s
    // failure result. Readback from that same process is not durable evidence.
    if (Platform.OS !== 'ios' || !(await SecureStore.isAvailableAsync())) throw new GitHubError('unsupported');
  };
  // Check availability before callbacks (including installation reset) can run.
  const checkedInstall: InstallBoundary = {
    async isUnlocked() { await requireAvailable(); return install.isUnlocked(); },
    hasStamp: () => install.hasStamp(),
    writeStamp: () => install.writeStamp(),
  };
  return createSecureSessionStorage({
    get: key => SecureStore.getItemAsync(key, options),
    set: (key, value) => SecureStore.setItemAsync(key, value, options),
    remove: key => SecureStore.deleteItemAsync(key, options),
  }, checkedInstall, data);
}
