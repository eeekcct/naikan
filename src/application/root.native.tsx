import { useEffect, useSyncExternalStore, type ReactNode } from 'react';
import { UiProvider } from '../ui/provider';
import { createNativeApplication, type NativeApplication } from './native-runtime';

const release = createNativeApplication();

export function ApplicationProvider({ children, application = release }: { children: ReactNode; application?: NativeApplication }) {
  const { state, data, store } = useSyncExternalStore(application.subscribe, application.getSnapshot);
  useEffect(() => application.attach(), [application]);
  return <UiProvider value={{ data, store, mode: 'native', native: { application, state } }}>{children}</UiProvider>;
}