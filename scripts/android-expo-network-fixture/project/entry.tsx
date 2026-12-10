import {registerRootComponent, requireNativeModule} from 'expo';
import {useEffect, useRef, useState} from 'react';
import {AppState, Button, ScrollView, Text} from 'react-native';
import {runNoNetwork, runOfflineControl, runScenario, scenarios, type FixtureModule} from './run';

function Fixture() {
  const active = useRef<AbortController | null>(null);
  const [started, setStarted] = useState(false);
  const [report, setReport] = useState('Not run');
  useEffect(() => {
    const state = AppState.addEventListener('change', next => { if (next !== 'active') active.current?.abort(); });
    const blur = AppState.addEventListener('blur', () => active.current?.abort());
    return () => { active.current?.abort(); state.remove(); blur.remove(); };
  }, []);
  async function run(mode: 'offline' | 'loopback') {
    if (started || active.current || AppState.currentState !== 'active') return;
    const controller = new AbortController();
    active.current = controller;
    setStarted(true);
    setReport(mode === 'offline' ? 'Running no-network storage control' : 'Running synthetic loopback checks');
    const output = [];
    try {
      if (!('HermesInternal' in globalThis)) throw new Error();
      const bridge = requireNativeModule<FixtureModule>('NaikanExpoNetworkFixture');
      const startup = await runNoNetwork(bridge, controller.signal);
      const session = {fixture: 'expo-network', runtime: 'Hermes', mode, startup};
      if (!startup.noTransport || controller.signal.aborted) {
        setReport(JSON.stringify({...session, status: 'invalid-startup'}, null, 2));
        return;
      }
      if (mode === 'offline') {
        try {
          const idle = await runOfflineControl(bridge, controller.signal);
          const status = controller.signal.aborted || !idle.noTransport ? 'invalid-control' :
            startup.storageClean && startup.attributionClean && idle.storageClean && idle.attributionClean
              ? 'no-mutation-observed' : 'storage-not-clean';
          setReport(JSON.stringify({...session, status, idle}, null, 2));
        } catch {
          setReport(JSON.stringify({...session, status: 'invalid-control'}, null, 2));
        }
        return;
      }
      for (const row of scenarios) {
        const result = await runScenario(bridge, row, controller.signal);
        output.push(result);
        // A failed or unsettled exchange is never allowed to contaminate a later case.
        if (!result.passed || controller.signal.aborted) break;
      }
      const passed = startup.storageClean && startup.attributionClean && !controller.signal.aborted &&
        output.length === scenarios.length && output.every(row => row.passed);
      setReport(JSON.stringify({...session, passed, cases: output}, null, 2));
    } catch { setReport('Fixture unavailable; no valid evidence'); }
    finally { active.current = null; }
  }
  return <ScrollView contentContainerStyle={{paddingHorizontal: 24, paddingVertical: 64}}>
    <Text>Android Expo network fixture — synthetic only</Text>
    <Button title="Run no-network control" disabled={started} onPress={() => void run('offline')} />
    <Button title="Run NET-01 loopback" disabled={started} onPress={() => void run('loopback')} />
    <Text selectable>{report}</Text>
  </ScrollView>;
}
registerRootComponent(Fixture);
