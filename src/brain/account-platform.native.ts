import * as Clipboard from 'expo-clipboard';
import {copyUserCode} from './user-code';
import {fetch} from 'expo/fetch';
import * as SecureStore from 'expo-secure-store';
import * as WebBrowser from 'expo-web-browser';
import {authorizedRepositories} from './account-core';
import {VERIFY_URL} from './device-flow-core';
export const accountAvailable=true;
const clientKey='naikan.github.client-id.v1';
export const readClientId=()=>SecureStore.getItemAsync(clientKey);
export const writeClientId=(value:string)=>value?SecureStore.setItemAsync(clientKey,value,{keychainAccessible:SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY}):SecureStore.deleteItemAsync(clientKey);
const key='naikan.github.account.v1';
export const readAccount=()=>SecureStore.getItemAsync(key);
export const writeAccount=(value:string)=>SecureStore.setItemAsync(key,value,{keychainAccessible:SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY});
export const listAuthorized=(token:string,signal:AbortSignal)=>authorizedRepositories(fetch,token,signal);
export async function openVerification(){await WebBrowser.openBrowserAsync(VERIFY_URL);}

export const copyVerificationCode=(code:string)=>copyUserCode(code,value=>Clipboard.setStringAsync(value,{android:{isSensitive:true}}));
