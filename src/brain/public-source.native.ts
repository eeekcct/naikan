import {fetch} from 'expo/fetch';
import {githubSource} from './github-source';
import type {Source} from './model';
export const publicAvailable=true;
export async function publicSource(name:string,signal:AbortSignal,expectedIdentity?:string):Promise<Source>{
 return githubSource(fetch,name,signal,{kind:'public'},expectedIdentity);
}
