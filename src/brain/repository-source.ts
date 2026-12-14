import type {AuthorizedRepository} from './account-core';
import type {ConnectionFailure} from './connection-error';
import type {Source} from './model';

export async function repositorySource(repo:AuthorizedRepository,token:string,signal:AbortSignal,expiresAt:number,onClose:(failure:ConnectionFailure)=>void):Promise<Source>{
 void repo;void token;void signal;void expiresAt;void onClose;
 throw Error('GitHub connection is native-only');
}
