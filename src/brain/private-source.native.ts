import type {ConnectionFailure} from './connection-error';
// Native preview: enable only with configured GitHub App Client ID.
// Use synthetic private repositories until device acceptance.
import {fetch} from 'expo/fetch';
import {githubSource} from './github-source';
import type {Source} from './model';
export async function privateSource(name:string,token:string,signal:AbortSignal,expectedIdentity?:string,expiresAt?:number,onClose?:(failure:ConnectionFailure)=>void,visibility:'public'|'private'='private'):Promise<Source>{
 return githubSource(fetch,name,signal,{kind:'private',token,expiresAt,onClose,visibility,previewMedia:process.env.EXPO_PUBLIC_NAIKAN_PRIVATE_IMAGES==='1'},expectedIdentity);
}
