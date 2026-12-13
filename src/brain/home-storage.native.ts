import * as SecureStore from 'expo-secure-store';
export const readHome=(key:string)=>SecureStore.getItemAsync('naikan.home.'+key);
export const writeHome=(key:string,value:string)=>SecureStore.setItemAsync('naikan.home.'+key,value);
