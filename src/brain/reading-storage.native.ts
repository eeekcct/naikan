import * as SecureStore from 'expo-secure-store';
export async function readPosition(key:string){return SecureStore.getItemAsync(key);}
export async function writePosition(key:string,value:string){await SecureStore.setItemAsync(key,value);}
export async function removePosition(key:string){await SecureStore.deleteItemAsync(key);}
