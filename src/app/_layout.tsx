import { Stack } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { LibraryProvider } from '../brain/session';
import { useColors } from '../brain/ui';
export default function Layout(){const c=useColors();return <LibraryProvider><StatusBar style="auto"/><Stack screenOptions={{headerStyle:{backgroundColor:c.bg},headerTintColor:c.fg,headerShadowVisible:false,contentStyle:{backgroundColor:c.bg}}}><Stack.Screen name="index" options={{headerShown:false}}/><Stack.Screen name="categories" options={{title:"Categories"}}/><Stack.Screen name="explore" options={{title:'Files'}}/><Stack.Screen name="object/[id]" options={{title:''}}/><Stack.Screen name="file" options={{title:'File'}}/></Stack></LibraryProvider>;}
