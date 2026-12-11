import { registerRootComponent, requireNativeModule } from 'expo';
import { useRef, useState } from 'react';
import { Button, Text, View } from 'react-native';
import { FixtureClient } from './client';
import type { Command } from './wire';

// Standalone smoke entry: never renders a native body or accepts user data.
function App() {
  const [status, setStatus] = useState('Not run');
  const busy = useRef(false);
  const run = async () => {
    if (busy.current) return;
    busy.current = true;
    setStatus('Running');
    try {
      const module = requireNativeModule<{ command: Command }>('NaikanStoreOwnerFixture');
      const fixture = new FixtureClient((...args) => module.command(...args));
      if (!fixture.grant()) throw new Error();
      try {
        const saved = await fixture.run('save');
        const read = await fixture.run('read');
        if (saved !== 'saved' || read !== 'body' || !fixture.revoke() || !fixture.retry()) throw new Error();
      } finally {
        fixture.lock();
      }
      setStatus('Fixture control passed');
    } catch {
      setStatus('Fixture control denied');
    } finally {
      busy.current = false;
    }
  };
  return <View style={{ padding: 32 }}><Button title="Run fixed fixture control" onPress={run} disabled={status === 'Running'} /><Text>{status}</Text></View>;
}

registerRootComponent(App);
