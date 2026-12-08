import { Stack } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { useColorScheme } from 'react-native';
import { DemoProvider } from '@/ui/provider';
import { useColors } from '@/ui/primitives';

export default function RootLayout() {
  const c = useColors();
  const dark = useColorScheme() === 'dark';
  return <DemoProvider>
    <StatusBar style={dark ? 'light' : 'dark'} />
    <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: c.bg } }} />
  </DemoProvider>;
}