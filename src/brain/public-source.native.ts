import type {Source} from './model';
// Retain the platform capability flag for the public-snapshot settings UI.
export const publicAvailable=true;
// There is no anonymous native network entry point. All repository opens
// must pass AccountSession.authorize and the authenticated snapshot adapter.
export async function publicSource(name:string,signal:AbortSignal,expectedIdentity?:string):Promise<Source>{void name;void signal;void expectedIdentity;throw Error('Select a repository authorized by your GitHub App.');}
