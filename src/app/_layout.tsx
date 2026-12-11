import { StatusBar } from 'expo-status-bar';
import { useColorScheme } from 'react-native';
import { ApplicationNavigator, ApplicationProvider } from '@/application/root';
import { useColors } from '@/ui/primitives';

export default function RootLayout() {
  const c = useColors();
  const dark = useColorScheme() === 'dark';
  return <ApplicationProvider>
    <StatusBar style={dark ? 'light' : 'dark'} />
    <ApplicationNavigator screenOptions={{ headerShown: false, contentStyle: { backgroundColor: c.bg } }} />
  </ApplicationProvider>;
}