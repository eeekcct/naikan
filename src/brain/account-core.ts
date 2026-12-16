import {dict,list,utf8} from './model';
import {repositoryName,checkRepositoryIdentity} from './source-registry';
import {appAccessToken,type Credentials} from './device-flow-core';
import type {GitHubFetch} from './github-source';
import {decodeUtf8} from '../core/config-input';
export type AuthorizedRepository={name:string;identity:string;private:boolean};
export type Account={version:1;clientId:string;credentials:Credentials};
export function decodeAccount(raw:string|null,clientId:string):Account|null{
 if(raw===null||raw==='null')return null;
 if(utf8(raw).length>2048)throw Error('Invalid saved GitHub login');
 const a=dict(JSON.parse(raw)),c=dict(a.credentials);
 if(a.version!==1||a.clientId!==clientId||typeof c.refreshToken!=='string'||!/^ghr_[A-Za-z0-9_]{20,}$/.test(c.refreshToken)||c.refreshToken.length>512||c.refreshToken.trim()!==c.refreshToken||typeof c.expiresAt!=='number'||typeof c.refreshExpiresAt!=='number'||!Number.isSafeInteger(c.expiresAt)||!Number.isSafeInteger(c.refreshExpiresAt)||c.expiresAt<1||c.refreshExpiresAt<c.expiresAt)throw Error('Invalid saved GitHub login');
 return {version:1,clientId,credentials:{accessToken:appAccessToken(c.accessToken),refreshToken:c.refreshToken,expiresAt:c.expiresAt,refreshExpiresAt:c.refreshExpiresAt}};
}
export function encodeAccount(value:Account){const raw=JSON.stringify(value);decodeAccount(raw,value.clientId);return raw;}
export class AccessRemoved extends Error {}
export async function authorizedRepositories(fetch:GitHubFetch,token:string,signal:AbortSignal):Promise<AuthorizedRepository[]>{
 const authorization='Bearer '+appAccessToken(token);
 async function get(path:string){
  if(signal.aborted)throw Error('GitHub request canceled');
  const url='https://api.github.com'+path,c=new AbortController(),abort=()=>c.abort();signal.addEventListener('abort',abort,{once:true});if(signal.aborted)abort();const timer=setTimeout(abort,15000);
  try{
   const r=await fetch(url,{method:'GET',headers:{Authorization:authorization,Accept:'application/vnd.github+json','X-GitHub-Api-Version':'2022-11-28','Cache-Control':'no-store'},credentials:'omit',redirect:'error',signal:c.signal});
   if([401,403,404].includes(r.status))throw new AccessRemoved('GitHub request denied');
   if(!r.ok||r.redirected||r.url!==url||!r.body)throw Error('GitHub request denied');
   const reader=r.body.getReader(),parts:Uint8Array[]=[];let n=0;
   try{while(true){const {done,value}=await reader.read();if(done)break;if(value){n+=value.length;if(n>2*1024*1024)throw Error('Response too large');parts.push(value);}}if(c.signal.aborted)throw Error('Request canceled or timed out');}finally{c.abort();try{await reader.cancel();}catch{/* closed */}}
   if(signal.aborted)throw Error('Canceled');const bytes=new Uint8Array(n);let at=0;for(const p of parts){bytes.set(p,at);at+=p.length;}const text=decodeUtf8(bytes);if(text===undefined)throw Error('Invalid response');return dict(JSON.parse(text));
  }catch(error){if(error instanceof AccessRemoved)throw error;throw Error('Could not verify authorized GitHub repositories');}finally{clearTimeout(timer);signal.removeEventListener('abort',abort);c.abort();}
 }
 const ids:number[]=[];
 for(let page=1;page<=5;page++){
  const data=await get('/user/installations?per_page=100&page='+page),rows=list(data.installations);
  for(const row of rows){if(typeof row.id!=='number'||!Number.isSafeInteger(row.id)||row.id<1||ids.includes(row.id))throw Error('Invalid GitHub installation list');const permissions=dict(row.permissions);if(permissions.contents==='read'&&permissions.metadata==='read'&&Object.keys(permissions).every(k=>k==='contents'||k==='metadata'))ids.push(row.id);}
  if(rows.length<100)break;if(page===5)throw Error('Installation list limit exceeded');
 }
 if(ids.length>20)throw Error('Installation list limit exceeded');
 const result=new Map<string,AuthorizedRepository>();
 for(const id of ids){for(let page=1;page<=5;page++){
  const data=await get('/user/installations/'+id+'/repositories?per_page=100&page='+page),rows=list(data.repositories);
  for(const r of rows){if(typeof r.private!=='boolean')throw Error('Invalid repository visibility');if(typeof r.full_name!=='string'||typeof r.id!=='number'||!Number.isSafeInteger(r.id)||r.id<1)throw Error('Invalid repository list');const identity=checkRepositoryIdentity(undefined,'repo-'+r.id),name=repositoryName(r.full_name);const old=result.get(identity);if(old&&(old.name!==name||old.private!==r.private))throw Error('Conflicting repository identity');result.set(identity,{identity,name,private:r.private});if(result.size>500)throw Error('Repository list limit exceeded');}
  if(rows.length<100)break;if(page===5)throw Error('Repository list limit exceeded');
 }}
 return [...result.values()].sort((a,b)=>a.name.localeCompare(b.name));
}
