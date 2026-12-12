import type { ReactNode } from 'react';
import { createNativeApplication } from './native-runtime';
import { NativeApplicationProvider } from './native-provider';

export { ApplicationNavigator } from './navigation.native';

const release = createNativeApplication();

export function ApplicationProvider({ children }: { children: ReactNode }) {
  return <NativeApplicationProvider application={release}>{children}</NativeApplicationProvider>;
}