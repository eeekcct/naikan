import * as SecureStore from 'expo-secure-store';
export async function readTabs(key:string):Promise<string|null>{return SecureStore.getItemAsync('naikan.tabs.'+key);}
export async function writeTabs(key:string,value:string):Promise<void>{await SecureStore.setItemAsync('naikan.tabs.'+key,value);}
