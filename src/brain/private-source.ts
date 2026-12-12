import type {Source} from './model';
export async function privateSource(name:string,token:string,signal:AbortSignal,expectedIdentity?:string):Promise<Source>{
 void name;void token;void signal;void expectedIdentity;throw Error('Private connection is native-only');
}
