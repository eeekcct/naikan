import { isPublicClientId } from '../connection/controller';
import { createNativeApplication, type NativeApplication, type NativeApplicationPorts } from './native-runtime';

type ValidationPorts = NativeApplicationPorts & Required<Pick<NativeApplicationPorts, 'contentCache'>>;

function hasMethods(value: unknown, keys: readonly string[]): boolean {
  return value !== null && typeof value === 'object' && keys.every(key => typeof (value as Record<string, unknown>)[key] === 'function');
}

// This is a presence check, not evidence that a native adapter is safe.
function complete(ports?: Partial<NativeApplicationPorts>): ports is ValidationPorts {
  return !!ports && typeof ports.fetch === 'function' && typeof ports.openBrowser === 'function' &&
    hasMethods(ports.clock, ['now', 'wallNow', 'after']) && hasMethods(ports.lifecycle, ['isActive', 'subscribe']) &&
    hasMethods(ports.sessionStorage, ['readSession', 'writeSession', 'readPurge', 'writePurge', 'clearPurge', 'purgeData', 'verifyPurged']) &&
    hasMethods(ports.readingStore, ['loadSize', 'saveSize', 'loadPositions', 'savePosition']) &&
    hasMethods(ports.contentCache, ['read', 'write']);
}

/** Only a reviewed Android composition may supply ports; no fallback to Expo fetch or SecureStore. */
export function createAndroidValidationApplication(clientId?: string, ports?: Partial<NativeApplicationPorts>): NativeApplication {
  if (clientId === undefined || !isPublicClientId(clientId) || !complete(ports)) return createNativeApplication();
  return createNativeApplication(ports, clientId);
}
