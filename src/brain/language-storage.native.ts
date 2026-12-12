import * as SecureStore from 'expo-secure-store';
const key='naikan.language.v1';
export const readLanguage=()=>SecureStore.getItemAsync(key);
export const writeLanguage=(value:string)=>SecureStore.setItemAsync(key,value);
export function systemLocale(){return Intl.DateTimeFormat().resolvedOptions().locale;}
