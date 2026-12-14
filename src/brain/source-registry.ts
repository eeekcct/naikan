export function repositoryName(value:string):string{
 const name=value.trim().toLowerCase(),m=/^([a-z0-9][a-z0-9-]{0,38})\/([a-z0-9_.-]{1,100})$/.exec(name);
 if(!m||m[0]!==name||['.','..'].includes(m[2]))throw Error('Enter owner/repository');
 return name;
}
function repoIdentity(value:unknown):value is string{
 return typeof value==='string'&&/^repo-[1-9][0-9]{0,15}$/.test(value)&&Number.isSafeInteger(Number(value.slice(5)))&&value==='repo-'+Number(value.slice(5));
}
export function checkRepositoryIdentity(expected:string|undefined,actual:string|undefined){
 if(!repoIdentity(actual)||expected!==undefined&&actual!==expected)throw Error('Repository identity changed or is unavailable. No data was opened.');
 return actual;
}
