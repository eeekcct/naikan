import type {Source} from './model';
export async function privateSource(name:string,token:string,signal:AbortSignal,expectedIdentity?:string,expiresAt?:number,onClose?:()=>void,visibility:'public'|'private'='private'):Promise<Source>{
 void name;void token;void signal;void expectedIdentity;void expiresAt;void onClose;void visibility;throw Error('Private connection is native-only');
}
