import { createContext, useContext, useState, type ReactNode } from 'react';
import { Platform } from 'react-native';
import { fixtureProvider } from './fixture';
import type { Access, DataProvider, Progress, ReadingStore } from './port';
import { readProgress } from './reading';

const key = 'naikan.synthetic.reading.v1';
let inMemory = readProgress(null);
const fixtureStore: ReadingStore = {
  load() {
    if (Platform.OS === 'web' && typeof window !== 'undefined') {
      try { const value = window.localStorage.getItem(key); if (value) return readProgress(value); } catch { /* Use session memory. */ }
    }
    return inMemory;
  },
  save(progress) {
    inMemory = progress;
    if (Platform.OS === 'web' && typeof window !== 'undefined') {
      try { window.localStorage.setItem(key, JSON.stringify(progress)); } catch { /* Use session memory. */ }
    }
  },
};

export type Scenario = 'ready' | 'checking' | 'locked' | 'failed' | 'indexing' | 'partial' | 'empty';
type AppModel = {
  data: DataProvider; store: ReadingStore; mode: 'demo' | 'native';
  demo?: { scenario: Scenario; setScenario: (scenario: Scenario) => void };
};
const Context = createContext<AppModel | null>(null);
export function UiProvider({ value, children }: { value: AppModel; children: ReactNode }) {
  return <Context.Provider value={value}>{children}</Context.Provider>;
}
export function DemoProvider({ children }: { children: ReactNode }) {
  const [scenario, setScenario] = useState<Scenario>('ready');
  const access: Access = scenario === 'locked' || scenario === 'failed' || scenario === 'checking' ? scenario : 'ready';
  const data: DataProvider = {
    ...fixtureProvider,
    ...(access !== 'ready' || scenario === 'empty' ? {
      repositories: [], categories: [], books: [], search: () => [],
      browse: () => ({ status: access === 'ready' ? 'empty' as const : 'locked' as const }),
      document: () => ({ status: access === 'ready' ? 'missing' as const : 'locked' as const }),
    } : {}),
    access,
    index: scenario === 'indexing' ? 'building' : scenario === 'partial' ? 'partial' : 'ready',
    retry() { setScenario('ready'); },
  };
  return <UiProvider value={{ data, store: fixtureStore, mode: 'demo', demo: { scenario, setScenario } }}>{children}</UiProvider>;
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
