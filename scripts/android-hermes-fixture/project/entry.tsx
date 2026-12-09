import {registerRootComponent, requireNativeModule} from 'expo';
import {useRef, useState} from 'react';
import {AppState, Button, Platform, StyleSheet, Text} from 'react-native';
import {SafeAreaProvider, SafeAreaView} from 'react-native-safe-area-context';

import {runForegroundTransfer, type FixtureModule} from './transfer';

function Fixture() {
  const inProgress = useRef(false);
  const [running, setRunning] = useState(false);
  const [result, setResult] = useState('Not run');
  async function run() {
    if (inProgress.current) return;
    inProgress.current = true;
    setRunning(true);
    setResult('Running…');
    try {
      const {HermesInternal} = globalThis as typeof globalThis & {HermesInternal?: unknown};
      if (Platform.OS !== 'android' || !HermesInternal || __DEV__) {
        setResult('NAIKAN_HERMES_FIXTURE FAIL: requires bundled release Android/Hermes');
        return;
      }
      const native = requireNativeModule<FixtureModule>('NaikanHermesFixture');
      const outcome = await runForegroundTransfer(native, () => performance.now(), {
        isActive: () => AppState.currentState === 'active',
        subscribeToExit(interrupt) {
          const state = AppState.addEventListener('change', next => { if (next !== 'active') interrupt(); });
          const blur = AppState.addEventListener('blur', interrupt);
          return () => { state.remove(); blur.remove(); };
        },
      });
      if (outcome.status === 'interrupted') {
        setResult('NAIKAN_HERMES_FIXTURE INTERRUPTED: app left foreground or lost focus; rerun in foreground');
        return;
      }
      const {elapsedMs, ...counts} = outcome.sample;
      setResult(`NAIKAN_HERMES_FIXTURE PASS\n${JSON.stringify({runtime: 'Hermes', api: Platform.Version, ...counts, elapsed_ms: elapsedMs})}`);
    } catch (error) {
      // The fixture has no private input, but keep native exception details out of the report.
      const reason = error instanceof Error && [
        'invalid synthetic response', 'invalid chunk size', 'synthetic byte mismatch', 'incomplete transfer', 'invalid elapsed time',
      ].includes(error.message) ? error.message : 'native module or transfer failed';
      setResult(`NAIKAN_HERMES_FIXTURE FAIL: ${reason}`);
    } finally {
      setRunning(false);
      inProgress.current = false;
    }
  }
  return (
    <SafeAreaProvider>
      <SafeAreaView style={styles.screen}>
        <Text style={styles.title}>Naikan Hermes mailbox fixture</Text>
        <Text>Offline synthetic data · no GitHub access</Text>
        <Button title="Run near-limit transfer" disabled={running} onPress={() => { void run(); }} />
        <Text testID="fixture-result" selectable accessibilityLiveRegion="polite">{result}</Text>
      </SafeAreaView>
    </SafeAreaProvider>
  );
}

const styles = StyleSheet.create({
  screen: {flex: 1, padding: 20, gap: 16, backgroundColor: '#fff'},
  title: {fontSize: 22, fontWeight: '600'},
});
registerRootComponent(Fixture);
