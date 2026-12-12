import * as Linking from 'expo-linking';
import { AppState, Platform } from 'react-native';
import { DeviceFlow } from '../core/githubDevice';
import type { GitHubSession } from '../core/session';
import { ConnectionController, type ConnectionAppState } from './controller';

const appState: ConnectionAppState = {
  isActive: () => AppState.currentState === 'active',
  subscribe(listener) {
    const subscription = AppState.addEventListener('change', state => listener(state === 'active'));
    return () => subscription.remove();
  },
};

/** Native-only entry point. The owner must initialize the session and keep it in sync with AppState. */
export function createNativeConnectionController(session: GitHubSession) {
  if (Platform.OS !== 'ios' && Platform.OS !== 'android') throw new Error('Device Flow is available only on iOS and Android');
  return new ConnectionController({
    session,
    flow: new DeviceFlow(session.transport),
    clock: session.transport.clock,
    appState,
    openBrowser: url => Linking.openURL(url),
  });
}
