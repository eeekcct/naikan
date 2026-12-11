import { requireNativeModule } from 'expo';
import type { ReactNode } from 'react';
import { fixtureProvider } from '@/ui/fixture';
import { UiProvider } from '@/ui/provider';
import { createFixtureReadingStore } from './fixture-store';
export { Stack as ApplicationNavigator } from 'expo-router';

const record = requireNativeModule<Parameters<typeof createFixtureReadingStore>[0]>('NaikanReadingFixture');
const store = createFixtureReadingStore(record);
const model = { data: fixtureProvider, store, mode: 'demo', demo: { scenario: 'ready', setScenario() {} } } as const;

export function ApplicationProvider({ children }: { children: ReactNode }) {
  return <UiProvider value={model}>{children}</UiProvider>;
}