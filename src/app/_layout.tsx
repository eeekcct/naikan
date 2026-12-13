import {TabHistoryProvider} from '../brain/tab-history-context';
import { Stack } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { LibraryProvider } from '../brain/session';
import { useColors } from '../brain/ui';
import {LanguageProvider,useLanguage} from '../brain/language';
export default function Layout(){return <LanguageProvider><RootStack/></LanguageProvider>;}
function RootStack(){const {t}=useLanguage();const c=useColors();return <LibraryProvider><TabHistoryProvider><StatusBar style="auto"/><Stack screenOptions={{headerStyle:{backgroundColor:c.bg},headerTintColor:c.fg,headerShadowVisible:false,contentStyle:{backgroundColor:c.bg}}}><Stack.Screen name="index" options={{headerShown:false}}/><Stack.Screen name="workspace" options={{headerShown:false}}/><Stack.Screen name="categories" options={{title:t("Categories")}}/><Stack.Screen name="explore" options={{title:t('Files')}}/><Stack.Screen name="object/[id]" options={{title:''}}/><Stack.Screen name="file" options={{title:t('File')}}/></Stack></TabHistoryProvider></LibraryProvider>;}
