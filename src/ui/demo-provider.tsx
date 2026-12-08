import { useState, type ReactNode } from 'react';
import { fixtureProvider } from './fixture';
import type { Access, DataProvider, ReadingStore } from './port';
import { UiProvider, type Scenario } from './provider';
import { readProgress } from './reading';

const key = 'naikan.synthetic.reading.v1';
let inMemory = readProgress(null);
const fixtureStore: ReadingStore = {
  load() {
    if (typeof window !== 'undefined') {
      try { const value = window.localStorage.getItem(key); if (value) return readProgress(value); } catch { /* Use session memory. */ }
    }
    return inMemory;
  },
  save(progress) {
    inMemory = progress;
    if (typeof window !== 'undefined') {
      try { window.localStorage.setItem(key, JSON.stringify(progress)); } catch { /* Use session memory. */ }
    }
  },
};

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