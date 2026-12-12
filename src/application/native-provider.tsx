import { useEffect, useSyncExternalStore, type ReactNode } from 'react';
import { UiProvider } from '../ui/provider';
import type { NativeApplication } from './native-runtime';

export function NativeApplicationProvider({ children, application }: { children: ReactNode; application: NativeApplication }) {
  const { state, data, store, logoutStatus, canLogout } = useSyncExternalStore(application.subscribe, application.getSnapshot);
  useEffect(() => application.attach(), [application]);
  return <UiProvider value={{ data, store, mode: 'native', native: { application, state, logoutStatus, canLogout } }}>{children}</UiProvider>;
}