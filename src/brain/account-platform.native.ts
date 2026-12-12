import {fetch} from 'expo/fetch';
import * as SecureStore from 'expo-secure-store';
import * as WebBrowser from 'expo-web-browser';
import {authorizedRepositories} from './account-core';
import {VERIFY_URL} from './device-flow-core';
export const accountClientId=process.env.EXPO_PUBLIC_NAIKAN_GITHUB_CLIENT_ID??'';
const key='naikan.github.account.v1';
export const readAccount=()=>SecureStore.getItemAsync(key);
export const writeAccount=(value:string)=>SecureStore.setItemAsync(key,value,{keychainAccessible:SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY});
export const listAuthorized=(token:string,signal:AbortSignal)=>authorizedRepositories(fetch,token,signal);
export async function openVerification(){await WebBrowser.openBrowserAsync(VERIFY_URL);}
