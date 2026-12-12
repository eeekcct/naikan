import { Stack } from 'expo-router';
import type { ComponentProps } from 'react';
import { useUi } from '../ui/provider';
import { allowPrivateRoutes } from './android-release';

export function ApplicationNavigator({ screenOptions }: Pick<ComponentProps<typeof Stack>, 'screenOptions'>) {
  const { native } = useUi();
  return <Stack screenOptions={screenOptions}>
    <Stack.Screen name="connection" />
    <Stack.Protected guard={allowPrivateRoutes(native?.state ?? 'disabled')}>
      <Stack.Screen name="index" />
      <Stack.Screen name="explore" />
      <Stack.Screen name="repo/[repo]" />
      <Stack.Screen name="file/[id]" />
      <Stack.Screen name="bookshelf" />
      <Stack.Screen name="book/[book]" />
      <Stack.Screen name="read/[book]" />
    </Stack.Protected>
  </Stack>;
}