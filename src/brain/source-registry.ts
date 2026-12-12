// Device-local connection preferences, never a Brain or credential store.
import {dict,list,utf8} from './model';
export const MAX_SOURCES=8;
export type Repository={name:string;identity:string};
export type Selection={kind:'sample'|'engineering'}|{kind:'public';identity:string};
export type Registry={version:1;repositories:Repository[];selected:Selection};
export const emptyRegistry=():Registry=>({version:1,repositories:[],selected:{kind:'sample'}});
export function repositoryName(value:string):string{
 const name=value.trim().toLowerCase(),m=/^([a-z0-9][a-z0-9-]{0,38})\/([a-z0-9_.-]{1,100})$/.exec(name);
 if(!m||m[0]!==name||['.','..'].includes(m[2]))throw Error('Enter owner/repository');
 return name;
}
function repoIdentity(value:unknown):value is string{
 return typeof value==='string'&&/^repo-[1-9][0-9]{0,15}$/.test(value)&&Number.isSafeInteger(Number(value.slice(5)))&&value==='repo-'+Number(value.slice(5));
}
export function decodeRegistry(raw:string|null):Registry{
 if(raw===null)return emptyRegistry();
 if(utf8(raw).length>2048)throw Error('Saved Brain list exceeds storage limit');
 const d=dict(JSON.parse(raw));if(d.version!==1)throw Error('Unsupported saved Brain list version');
 const repositories=list(d.repositories).map(r=>{
  if(Object.keys(r).some(k=>k!=='name'&&k!=='identity')||typeof r.name!=='string'||!repoIdentity(r.identity))throw Error('Invalid saved repository');
  return {name:repositoryName(r.name),identity:r.identity};
 });
 if(repositories.length>MAX_SOURCES||new Set(repositories.map(r=>r.name)).size!==repositories.length||new Set(repositories.map(r=>r.identity)).size!==repositories.length)throw Error('Duplicate or oversized Brain list');
 const s=dict(d.selected);let selected:Selection;
 if(s.kind==='sample'||s.kind==='engineering')selected={kind:s.kind};
 else if(s.kind==='public'&&repoIdentity(s.identity)&&repositories.some(r=>r.identity===s.identity))selected={kind:'public',identity:s.identity};
 else throw Error('Invalid selected Brain');
 return {version:1,repositories,selected};
}
export function encodeRegistry(value:Registry){const json=JSON.stringify(value);decodeRegistry(json);return json;}
export function registerRepository(registry:Registry,name:string,identity:string):Registry{
 name=repositoryName(name);if(!repoIdentity(identity))throw Error('Invalid repository identity');
 const existing=registry.repositories.find(r=>r.name===name);
 if(existing&&existing.identity!==identity)throw Error('Repository identity changed. Remove the old connection before registering this repository.');
 const repositories=registry.repositories.filter(r=>r.identity!==identity);
 if(repositories.length>=MAX_SOURCES)throw Error('Brain list is full. Remove a connection first.');
 const next:Registry={version:1,repositories:[{name,identity},...repositories],selected:{kind:'public',identity}};
 encodeRegistry(next);return next;
}
export function removeRepository(registry:Registry,identity:string):Registry{
 return {...registry,repositories:registry.repositories.filter(r=>r.identity!==identity),selected:registry.selected.kind==='public'&&registry.selected.identity===identity?{kind:'sample'}:registry.selected};
}
export function checkRepositoryIdentity(expected:string|undefined,actual:string|undefined){
 if(!repoIdentity(actual)||expected!==undefined&&actual!==expected)throw Error('Repository identity changed or is unavailable. No data was opened.');
 return actual;
}
