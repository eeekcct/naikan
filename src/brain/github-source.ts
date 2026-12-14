import {ConnectionFailure,connectionFailure,requestStage,type ConnectionStage} from './connection-error';
import {matchesGitBlob,publicBlobCache} from './blob-cache';
import {appAccessToken} from './device-flow-core';
import { decodeUtf8 } from '../core/config-input';
import { dict,list,str,safePath,type Source } from './model';
import {repositoryName,checkRepositoryIdentity} from './source-registry';
// GitHub's non-recursive Trees endpoint returns the whole directory without
// pagination. Permit the flat Brain objects/ directory to hold the manifest's
// supported 10,000 IDs, including GitHub's per-entry URL overhead. Other tree
// responses, blobs, entry counts and session/request limits stay bounded.
const TREE_RESPONSE_LIMIT=2*1024*1024, OBJECT_DIRECTORY_RESPONSE_LIMIT=8*1024*1024;
export type GitHubRequest={method:'GET';headers:Record<string,string>;credentials:'omit';redirect:'error';signal:AbortSignal};
export type GitHubFetch=(url:string,options:GitHubRequest)=>Promise<Pick<Response,'ok'|'status'|'redirected'|'url'|'headers'|'body'>>;
export type GitHubAccess={kind:'public'}|{kind:'private';token:string;visibility?:'public'|'private';previewMedia?:boolean;expiresAt?:number;onClose?:(failure:ConnectionFailure)=>void};
import {gitObjectFormat,isGitObjectId} from './git-object-id';
export async function githubSource(fetch:GitHubFetch,name:string,signal:AbortSignal,access:GitHubAccess,expectedIdentity?:string):Promise<Source>{
 const authenticated=access.kind==='private',isPrivate=access.kind==='private'&&access.visibility!=='public';let token=access.kind==='private'?appAccessToken(access.token):undefined;
 if(signal.aborted)throw Error('Snapshot connection closed');
 const normalized=repositoryName(name),[owner,repository]=normalized.split('/');
 const session=new AbortController();const expiresAt=access.kind==='private'?access.expiresAt:undefined,onClose=access.kind==='private'?access.onClose:undefined;let expiry:ReturnType<typeof setTimeout>|undefined;const close=(failure=new ConnectionFailure('session','Snapshot connection closed'))=>{if(session.signal.aborted)return;token=undefined;if(expiry!==undefined)clearTimeout(expiry);session.abort();onClose?.(failure);};const abortSession=()=>close();signal.addEventListener('abort',abortSession,{once:true});if(expiresAt!==undefined)expiry=setTimeout(abortSession,Math.max(0,expiresAt-Date.now()));
 const base='https://api.github.com/repos/'+encodeURIComponent(owner)+'/'+encodeURIComponent(repository);let requests=0;
 function assertOpen(){if(expiresAt!==undefined&&Date.now()>=expiresAt)close();if(signal.aborted||session.signal.aborted)throw Error('Snapshot connection closed');}
 async function getBytes(suffix:string,cap:number,raw=false):Promise<Uint8Array>{
  const stage=requestStage(suffix);assertOpen();if(++requests>(authenticated?256:48))throw new ConnectionFailure(stage,'Request budget reached; reconnect later');
  const controller=new AbortController(),abort=()=>controller.abort();session.signal.addEventListener('abort',abort,{once:true});let timedOut=false;const timer=setTimeout(()=>{timedOut=true;abort();},15000);if(session.signal.aborted)abort();
  try{
   const url=base+suffix,headers:Record<string,string>={Accept:raw?'application/vnd.github.raw+json':'application/vnd.github+json','X-GitHub-Api-Version':'2022-11-28'};
   if(authenticated){if(!token)throw Error('Snapshot connection closed');headers.Authorization='Bearer '+token;headers['Cache-Control']='no-store';}
   let r:Awaited<ReturnType<GitHubFetch>>;
   try{r=await fetch(url,{method:'GET',headers,credentials:'omit',redirect:'error',signal:controller.signal});}catch{if(session.signal.aborted)assertOpen();throw new ConnectionFailure(stage,timedOut?'GitHub request timed out':'GitHub request failed or was canceled');}
   if(r.redirected||authenticated&&r.url!==url) {const failure=new ConnectionFailure(stage,'Unexpected GitHub response URL');if(authenticated)close(failure);throw failure;}
   if(!r.ok){const failure=new ConnectionFailure(stage,r.status===401?'GitHub authentication failed':r.status===403||r.status===429?'GitHub rate limit or denied':r.status===404?'Repository or content unavailable':'GitHub request failed',r.status);if(authenticated&&[401,403,404].includes(r.status))close(failure);throw failure;}
   const declared=r.headers.get('content-length');if(declared!==null&&Number(declared)>cap)throw Error('Response limit exceeded');
   if(!r.body)throw Error('Streaming unavailable');const reader=r.body.getReader();const chunks:Uint8Array[]=[];let len=0;
   try{while(true){let chunk:Awaited<ReturnType<typeof reader.read>>;try{chunk=await reader.read();}catch{throw Error('GitHub response interrupted');}const {done,value}=chunk;if(done)break;if(value){len+=value.byteLength;if(len>cap)throw Error('Response limit exceeded');chunks.push(value);}}}finally{controller.abort();try{await reader.cancel();}catch{/* already closed */}}
   if(timedOut)throw new ConnectionFailure(stage,'GitHub request timed out');const bytes=new Uint8Array(len);let at=0;for(const c of chunks){bytes.set(c,at);at+=c.length;}assertOpen();return bytes;
  }catch(e){if(timedOut)throw new ConnectionFailure(stage,'GitHub request timed out');throw connectionFailure(e,stage);}finally{clearTimeout(timer);session.signal.removeEventListener('abort',abort);controller.abort();}
 }
 async function get(suffix:string,cap:number){const stage=requestStage(suffix),s=decodeUtf8(await getBytes(suffix,cap));if(s===undefined)throw new ConnectionFailure(stage,'Invalid UTF-8');try{return JSON.parse(s) as unknown;}catch{throw new ConnectionFailure(stage,'Invalid GitHub JSON response');}}
 let setupStage:ConnectionStage='repository';
 try{
 const meta=dict(await get('',256*1024));if(meta.private!==isPrivate||typeof meta.id!=='number'||!Number.isSafeInteger(meta.id)||meta.id<1)throw Error('Repository visibility or identity does not match the connection');
 if(authenticated&&(typeof meta.full_name!=='string'||meta.full_name.toLowerCase()!==normalized))throw Error('Repository name does not match the selected connection');
 checkRepositoryIdentity(expectedIdentity,'repo-'+meta.id);
 setupStage='commit';
 const commits=list(await get('/commits?per_page=1',256*1024));if(!commits.length)throw Error('Empty repository');const sha=str(commits[0].sha),treeSha=str(dict(dict(commits[0].commit).tree).sha);
 const format=gitObjectFormat(sha);if(!format||!isGitObjectId(treeSha,format))throw Error('Invalid snapshot');
 type Node={path:string;sha:string;type:string;mode:string;size?:number};
 const trees=new Map<string,Promise<Map<string,Node>>>(),blobs=new Map<string,Promise<Uint8Array>>();const acquired=new Set<string>();let retained=0,totalNodes=0;let objectDirectorySha:string|undefined;let allPaths:Promise<readonly string[]>|undefined;
 session.signal.addEventListener('abort',()=>{trees.clear();blobs.clear();acquired.clear();allPaths=undefined;retained=0;totalNodes=0;},{once:true});
 function tree(hash:string){assertOpen();let pending=trees.get(hash);if(!pending){pending=(async()=>{const t=dict(await get('/git/trees/'+hash,hash===objectDirectorySha?OBJECT_DIRECTORY_RESPONSE_LIMIT:TREE_RESPONSE_LIMIT));if(t.truncated!==false)throw Error('Directory incomplete');const result=new Map<string,Node>();for(const e of list(t.tree)){const path=str(e.path),sha=str(e.sha),type=str(e.type),mode=str(e.mode);if(!safePath(path)||path.includes('/')||!isGitObjectId(sha,format)||result.has(path))throw Error('Invalid directory entry');result.set(path,{path,sha,type,mode,size:typeof e.size==='number'?e.size:undefined});if(result.size>20000)throw Error('Directory entry budget exceeded');}if(totalNodes+result.size>50000)throw Error('Directory cache budget exceeded');totalNodes+=result.size;return result;})().catch(e=>{throw connectionFailure(e,'tree');});trees.set(hash,pending);pending.catch(()=>trees.delete(hash));}return pending;}
 async function locate(path:string){assertOpen();if(!safePath(path))throw Error('Unsafe path');const parts=path.split('/');let hash=treeSha;for(let i=0;i<parts.length;i++){const e=(await tree(hash)).get(parts[i]);assertOpen();if(!e)return undefined;if(i===parts.length-1){if(e.type!=='blob'||!['100644','100755'].includes(e.mode))throw Error('Not a regular file');return e;}if(e.type!=='tree'||e.mode!=='040000')throw Error('Not a regular directory');hash=e.sha;}}
 async function readBytes(path:string){const e=await locate(path);if(!e||e.size===undefined||!Number.isSafeInteger(e.size)||e.size<0||e.size>524288)throw Error('File unavailable or too large');let pending=blobs.get(e.sha);if(!pending){const size=e.size,identity='repo-'+meta.id;pending=(async()=>{assertOpen();const cached=isPrivate?undefined:publicBlobCache.get(identity,e.sha,size);if(cached)return cached;const bytes=await getBytes('/git/blobs/'+e.sha,524288,true);assertOpen();if(bytes.length!==size)throw Error('Blob size mismatch');if(!matchesGitBlob(bytes,e.sha,format))throw Error('Git blob integrity mismatch');if(!isPrivate)publicBlobCache.put(identity,e.sha,bytes);return bytes;})().catch(e=>{throw connectionFailure(e,'blob');});if(blobs.size<1024&&retained+size<=8*1024*1024){retained+=size;blobs.set(e.sha,pending);pending.catch(()=>{if(blobs.delete(e.sha))retained-=size;});}}const bytes=await pending;assertOpen();if(bytes.length!==e.size)throw Error('Blob size mismatch');if(!isPrivate&&acquired.size<256)acquired.add(path);return bytes.slice();}
 function listPaths(){assertOpen();if(!allPaths){allPaths=(async()=>{const t=dict(await get('/git/trees/'+treeSha+'?recursive=1',TREE_RESPONSE_LIMIT));if(t.truncated!==false)throw Error('Repository tree incomplete');const result:string[]=[];for(const e of list(t.tree)){if(!isGitObjectId(e.sha,format))throw new ConnectionFailure('tree','Invalid directory entry');if(e.type==='blob'&&['100644','100755'].includes(String(e.mode))&&typeof e.path==='string'&&safePath(e.path))result.push(e.path);if(result.length>5000)throw Error('File browser limit exceeded');}return result;})();allPaths.catch(()=>{allPaths=undefined;});}return allPaths.then(paths=>{assertOpen();return paths;});}
 setupStage='tree';
 const root=await tree(treeSha);const objectDirectory=root.get('objects');
 if(objectDirectory?.type==='tree'&&objectDirectory.mode==='040000')objectDirectorySha=objectDirectory.sha;
 return {key:normalized+'@'+sha,identity:'repo-'+meta.id,reuseIndex:!isPrivate,...(isPrivate?{private:true,...(access.kind==='private'&&access.previewMedia?{mediaSession:session.signal}:{})}:{}),label:normalized,diagnostics:()=>({requests,requestLimit:authenticated?256:48,acquiredFiles:isPrivate?0:acquired.size}),paths:[...root.keys()],has:async path=>!!await locate(path),listPaths,...(!isPrivate?{acquiredPaths:()=>{assertOpen();return [...acquired];},blobInfo:async(path:string)=>{const e=await locate(path);if(!e||typeof e.size!=='number'||!Number.isSafeInteger(e.size)||e.size<0||e.size>524288)return undefined;return {sha:e.sha,size:e.size};}}:{}),readBytes,async read(path){const s=decodeUtf8(await readBytes(path));if(s===undefined)throw Error('Invalid UTF-8');return s;}};
 }catch(e){const failure=connectionFailure(e,setupStage);close(failure);signal.removeEventListener('abort',abortSession);throw failure;}
}
