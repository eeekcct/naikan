import {registerRootComponent, requireNativeModule} from 'expo';
import {useEffect, useRef, useState} from 'react';
import {AppState, Button, ScrollView, Text} from 'react-native';
import {runSingleTablet, type FixtureModule} from './run';

function Fixture() {
  const active = useRef<AbortController | null>(null);
  const [started, setStarted] = useState(false);
  const [report, setReport] = useState('Not run');
  useEffect(() => {
    const state = AppState.addEventListener('change', next => { if (next !== 'active') active.current?.abort(); });
    const blur = AppState.addEventListener('blur', () => active.current?.abort());
    return () => { active.current?.abort(); state.remove(); blur.remove(); };
  }, []);
  async function run() {
    if (started || active.current || AppState.currentState !== 'active') return;
    const controller = new AbortController();
    active.current = controller;
    setStarted(true);
    setReport('Running synthetic loopback checks');
    try {
      if (!('HermesInternal' in globalThis)) throw new Error();
      const bridge = requireNativeModule<FixtureModule>('NaikanExpoNetworkFixture');
      const result = await runSingleTablet(bridge, controller.signal);
      setReport(JSON.stringify({fixture: 'expo-network', runtime: 'Hermes', mode: 'loopback', ...result}, null, 2));
    } catch { setReport('Fixture unavailable; no valid evidence'); }
    finally { active.current = null; }
  }
  return <ScrollView contentContainerStyle={{paddingHorizontal: 24, paddingVertical: 64}}>
    <Text>Android Expo network fixture — synthetic only</Text>
    <Button title="Run NET-01 single-tablet loopback" disabled={started} onPress={() => void run()} />
    <Text selectable>{report}</Text>
  </ScrollView>;
}
registerRootComponent(Fixture);
