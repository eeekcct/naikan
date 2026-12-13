// Client IDs are public identifiers, not App IDs, PATs, passwords or client secrets.
export function normalizeClientId(value:string){
 const id=value.trim();
 if(!/^[A-Za-z0-9_.-]{8,100}$/.test(id)||/^(?:gh[pousr]_|github_pat_)/i.test(id)||/^\d+$/.test(id)||/^[a-f0-9]{40,64}$/i.test(id))throw Error('Invalid GitHub App Client ID');
 return id;
}
