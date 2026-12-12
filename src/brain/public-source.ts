import type { Source } from './model';
export const publicAvailable=false;
export async function publicSource(name:string,signal:AbortSignal,expectedIdentity?:string):Promise<Source>{void name;void signal;void expectedIdentity;throw Error('Public connection is native-only');}
