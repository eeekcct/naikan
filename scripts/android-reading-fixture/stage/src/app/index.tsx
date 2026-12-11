import { router, useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { Action, Copy, Intro, Screen } from '@/ui/primitives';
import { useUi } from '@/ui/provider';

export default function FixtureHome() {
  const { store } = useUi();
  const [last, setLast] = useState(() => store.load().positions.at(-1));
  useFocusEffect(useCallback(() => setLast(store.load().positions.at(-1)), [store]));
  return <Screen>
    <Intro label="Synthetic Android test" title="Naikan Reading Fixture" detail="Offline · no credentials" />
    <Copy>{last ? `On disk: ${last.book} / ${last.edition} / ${last.chapter} / ${last.anchor}` : 'On disk: no saved position'}</Copy>
    <Action label="本棚" variant="primary" onPress={() => router.push('/bookshelf')} />
  </Screen>;
}