import { createContext, useContext, type ReactNode } from 'react';
import type { NativeApplication, NativeState } from '../application/native-runtime';
import type { DataProvider, Progress, ReadingStore } from './port';

export type Scenario = 'ready' | 'checking' | 'locked' | 'failed' | 'indexing' | 'partial' | 'empty';
type AppModel = { data: DataProvider; store: ReadingStore } & (
  | { mode: 'demo'; demo: { scenario: Scenario; setScenario: (scenario: Scenario) => void }; native?: never }
  | { mode: 'native'; native: { application: NativeApplication; state: NativeState }; demo?: never }
);
const Context = createContext<AppModel | null>(null);
export function UiProvider({ value, children }: { value: AppModel; children: ReactNode }) {
  return <Context.Provider value={value}>{children}</Context.Provider>;
}

export function useUi() {
  const context = useContext(Context);
  if (!context) throw new Error('UI requires a data provider');
  return context;
}
export function useReadingStore() {
  const { store } = useUi();
  return store;
}
export function updateProgress(store: ReadingStore, update: (previous: Progress) => Progress) {
  store.save(update(store.load()));
}
