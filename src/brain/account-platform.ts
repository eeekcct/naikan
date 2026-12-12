import type {AuthorizedRepository} from './account-core';
export const accountClientId='';
export async function readAccount():Promise<string|null>{return null;}
export async function writeAccount(value:string):Promise<void>{void value;throw Error('Native-only');}
export async function listAuthorized(token:string,signal:AbortSignal):Promise<AuthorizedRepository[]>{void token;void signal;throw Error('Native-only');}
export async function openVerification(){throw Error('Native-only');}
