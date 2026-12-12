// Candidate only: no screen or session currently calls this adapter.
// Enable only after native redirect, credential and revocation acceptance.
import {fetch} from 'expo/fetch';
import {githubSource} from './github-source';
import type {Source} from './model';
export async function privateSource(name:string,token:string,signal:AbortSignal,expectedIdentity?:string,expiresAt?:number,onClose?:()=>void):Promise<Source>{
 return githubSource(fetch,name,signal,{kind:'private',token,expiresAt,onClose},expectedIdentity);
}
