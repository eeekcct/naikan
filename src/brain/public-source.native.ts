import { fetch } from 'expo/fetch';
import { decodeUtf8 } from '../core/config-input';
import { dict,list,str,safePath,type Source } from './model';
import {repositoryName,checkRepositoryIdentity} from './source-registry';
export const publicAvailable=true;
const SHA=/^[a-f0-9]{40}$/;
export async function publicSource(name:string,signal:AbortSignal,expectedIdentity?:string):Promise<Source>{
 const normalized=repositoryName(name),[owner,repository]=normalized.split('/');
 const base='https://api.github.com/repos/'+encodeURIComponent(owner)+'/'+encodeURIComponent(repository);let requests=0;
 function assertOpen(){if(signal.aborted)throw Error('Snapshot connection closed');}
 async function getBytes(suffix:string,cap:number,raw=false):Promise<Uint8Array>{
  assertOpen();if(++requests>48)throw Error('Request budget reached; reconnect later');
  const controller=new AbortController(),abort=()=>controller.abort();signal.addEventListener('abort',abort,{once:true});const timer=setTimeout(abort,15000);if(signal.aborted)abort();
  try{
   const r=await fetch(base+suffix,{method:'GET',headers:{Accept:raw?'application/vnd.github.raw+json':'application/vnd.github+json','X-GitHub-Api-Version':'2022-11-28'},credentials:'omit',redirect:'error',signal:controller.signal});
   if(!r.ok||r.redirected)throw Error(r.status===403||r.status===429?'GitHub rate limit or denied':'Public request failed');
   const declared=r.headers.get('content-length');if(declared!==null&&Number(declared)>cap)throw Error('Response limit exceeded');
   if(!r.body)throw Error('Streaming unavailable');const reader=r.body.getReader();const chunks:Uint8Array[]=[];let len=0;
   try{while(true){const {done,value}=await reader.read();if(done)break;if(value){len+=value.byteLength;if(len>cap)throw Error('Response limit exceeded');chunks.push(value);}}}finally{controller.abort();try{await reader.cancel();}catch{/* already closed */}}
   const bytes=new Uint8Array(len);let at=0;for(const c of chunks){bytes.set(c,at);at+=c.length;}assertOpen();return bytes;
  }finally{clearTimeout(timer);signal.removeEventListener('abort',abort);controller.abort();}
 }
 async function get(suffix:string,cap:number){const s=decodeUtf8(await getBytes(suffix,cap));if(s===undefined)throw Error('Invalid UTF-8');return s;}
 const meta=dict(JSON.parse(await get('',256*1024)));if(meta.private!==false||typeof meta.id!=='number'||!Number.isSafeInteger(meta.id)||meta.id<1)throw Error('Only public repositories with valid identity are supported');
 checkRepositoryIdentity(expectedIdentity,'repo-'+meta.id);
 const commits=list(JSON.parse(await get('/commits?per_page=1',256*1024)));if(!commits.length)throw Error('Empty repository');const sha=str(commits[0].sha),treeSha=str(dict(dict(commits[0].commit).tree).sha);
 if(!SHA.test(sha)||!SHA.test(treeSha))throw Error('Invalid snapshot');
 type Node={path:string;sha:string;type:string;mode:string;size?:number};
 const trees=new Map<string,Promise<Map<string,Node>>>(),blobs=new Map<string,Promise<Uint8Array>>();let retained=0,totalNodes=0;
 function tree(hash:string){assertOpen();let pending=trees.get(hash);if(!pending){pending=(async()=>{const t=dict(JSON.parse(await get('/git/trees/'+hash,2*1024*1024)));if(t.truncated!==false)throw Error('Directory incomplete');const result=new Map<string,Node>();for(const e of list(t.tree)){const path=str(e.path),sha=str(e.sha),type=str(e.type),mode=str(e.mode);if(!safePath(path)||path.includes('/')||!SHA.test(sha)||result.has(path))throw Error('Invalid directory entry');result.set(path,{path,sha,type,mode,size:typeof e.size==='number'?e.size:undefined});if(result.size>20000)throw Error('Directory entry budget exceeded');}if(totalNodes+result.size>50000)throw Error('Directory cache budget exceeded');totalNodes+=result.size;return result;})();trees.set(hash,pending);pending.catch(()=>trees.delete(hash));}return pending;}
 async function locate(path:string){assertOpen();if(!safePath(path))throw Error('Unsafe path');const parts=path.split('/');let hash=treeSha;for(let i=0;i<parts.length;i++){const e=(await tree(hash)).get(parts[i]);assertOpen();if(!e)return undefined;if(i===parts.length-1){if(e.type!=='blob'||!['100644','100755'].includes(e.mode))throw Error('Not a regular file');return e;}if(e.type!=='tree'||e.mode!=='040000')throw Error('Not a regular directory');hash=e.sha;}}
 async function readBytes(path:string){const e=await locate(path);if(!e||e.size===undefined||!Number.isSafeInteger(e.size)||e.size<0||e.size>524288)throw Error('File unavailable or too large');let pending=blobs.get(e.sha);if(!pending){const size=e.size;pending=(async()=>{const bytes=await getBytes('/git/blobs/'+e.sha,524288,true);if(bytes.length!==size)throw Error('Blob size mismatch');return bytes;})();if(retained+size<=8*1024*1024){retained+=size;blobs.set(e.sha,pending);pending.catch(()=>{if(blobs.delete(e.sha))retained-=size;});}}const bytes=await pending;assertOpen();return bytes;}
 let allPaths:Promise<readonly string[]>|undefined;
 function listPaths(){assertOpen();if(!allPaths){allPaths=(async()=>{const t=dict(JSON.parse(await get('/git/trees/'+treeSha+'?recursive=1',2*1024*1024)));if(t.truncated!==false)throw Error('Repository tree incomplete');const result:string[]=[];for(const e of list(t.tree)){if(e.type==='blob'&&['100644','100755'].includes(String(e.mode))&&typeof e.path==='string'&&safePath(e.path))result.push(e.path);if(result.length>5000)throw Error('File browser limit exceeded');}return result;})();allPaths.catch(()=>{allPaths=undefined;});}return allPaths.then(paths=>{assertOpen();return paths;});}
 const root=await tree(treeSha);
 return {key:normalized+'@'+sha,identity:'repo-'+meta.id,label:normalized,paths:[...root.keys()],has:async path=>!!await locate(path),listPaths,readBytes,async read(path){const s=decodeUtf8(await readBytes(path));if(s===undefined)throw Error('Invalid UTF-8');return s;}};
}
