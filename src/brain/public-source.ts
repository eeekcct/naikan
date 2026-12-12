import type { Source } from './model';
export const publicAvailable=false;
export async function publicSource(name:string,signal:AbortSignal):Promise<Source>{void name;void signal;throw Error('Public connection is native-only');}
