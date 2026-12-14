import {ReadingProvider} from '../brain/reading-style';
import {TabHistoryProvider} from '../brain/tab-history-context';
import {androidPrivacy} from '../brain/privacy-platform';
import { Stack } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { LibraryProvider,useLibrary } from '../brain/session';
import { useColors } from '../brain/ui';
import {LanguageProvider,useLanguage} from '../brain/language';
export default function Layout(){return <LanguageProvider><ReadingProvider><RootStack/></ReadingProvider></LanguageProvider>;}
function RootStack(){return <LibraryProvider><TabHistoryProvider><NavigationStack/></TabHistoryProvider></LibraryProvider>;}
function NavigationStack(){const {t}=useLanguage(),s=useLibrary();const c=useColors();const canBrowse=!s.accountAvailable||!!(s.account.signedIn&&s.library);return <><StatusBar style="auto"/><Stack screenOptions={{animation:androidPrivacy?'none':undefined,headerStyle:{backgroundColor:c.bg},headerTintColor:c.fg,headerShadowVisible:false,contentStyle:{backgroundColor:c.bg}}}><Stack.Screen name="index" options={{headerShown:false}}/><Stack.Protected guard={canBrowse}><Stack.Screen name="workspace" options={{headerShown:false}}/><Stack.Screen name="categories" options={{title:t("Categories")}}/><Stack.Screen name="explore" options={{title:t('Files')}}/><Stack.Screen name="object/[id]" options={{title:''}}/><Stack.Screen name="file" options={{title:t('File')}}/></Stack.Protected></Stack></>;}
