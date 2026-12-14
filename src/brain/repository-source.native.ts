import type {AuthorizedRepository} from './account-core';
import type {ConnectionFailure} from './connection-error';
import type {Source} from './model';
import {fetch} from 'expo/fetch';
import {githubSource} from './github-source';

export async function repositorySource(repo:AuthorizedRepository,token:string,signal:AbortSignal,expiresAt:number,onClose:(failure:ConnectionFailure)=>void):Promise<Source>{
 return githubSource(fetch,repo.name,signal,{
  token,expiresAt,onClose,expectedPrivate:repo.private,previewMedia:process.env.EXPO_PUBLIC_NAIKAN_PRIVATE_IMAGES==='1'
 },repo.identity);
}
