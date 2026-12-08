import { Stack } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { useColorScheme } from 'react-native';
import { ApplicationProvider } from '@/application/root';
import { useColors } from '@/ui/primitives';

export default function RootLayout() {
  const c = useColors();
  const dark = useColorScheme() === 'dark';
  return <ApplicationProvider>
    <StatusBar style={dark ? 'light' : 'dark'} />
    <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: c.bg } }} />
  </ApplicationProvider>;
}