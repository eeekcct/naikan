import * as SecureStore from 'expo-secure-store';
const key='naikan.sources.v1';
export async function readSources(){return SecureStore.getItemAsync(key);}
export async function writeSources(value:string){await SecureStore.setItemAsync(key,value);}
