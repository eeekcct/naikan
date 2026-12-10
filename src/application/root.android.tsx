import type { ReactNode } from 'react';
import { createAndroidValidationApplication } from './android-validation';
import { ApplicationProvider as NativeApplicationProvider } from './root.native';

// This validation build deliberately supplies neither App configuration nor unaccepted native adapters.
const application = createAndroidValidationApplication();

export function ApplicationProvider({ children }: { children: ReactNode }) {
  return <NativeApplicationProvider application={application}>{children}</NativeApplicationProvider>;
}