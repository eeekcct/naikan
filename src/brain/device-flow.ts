import type {DeviceCode,Credentials} from './device-flow-core';
export async function beginAuthorization(clientId:string,signal:AbortSignal):Promise<DeviceCode>{void clientId;void signal;throw Error('GitHub authorization is native-only');}
export async function finishAuthorization(clientId:string,code:DeviceCode,signal:AbortSignal):Promise<Credentials>{void clientId;void code;void signal;throw Error('GitHub authorization is native-only');}
export async function renewAuthorization(clientId:string,previous:Credentials,signal:AbortSignal):Promise<Credentials>{void clientId;void previous;void signal;throw Error('GitHub authorization is native-only');}
