import type {Source} from './model';
export async function privateSource(name:string,token:string,signal:AbortSignal,expectedIdentity?:string,expiresAt?:number,onClose?:()=>void):Promise<Source>{
 void name;void token;void signal;void expectedIdentity;void expiresAt;void onClose;throw Error('Private connection is native-only');
}
