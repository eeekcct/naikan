import {gitObjectFormat,isGitObjectId} from './git-object-id';
import {ConnectionFailure,connectionFailure,requestStage,type ConnectionStage} from './connection-error';
import {matchesGitBlob} from './blob-cache';
import {appAccessToken} from './device-flow-core';
import { decodeUtf8 } from '../core/config-input';
import { dict,list,str,safePath,type Source } from './model';
import {repositoryName,checkRepositoryIdentity} from './source-registry';
// GitHub's non-recursive Trees endpoint returns the whole directory without
// pagination. Permit declared Brain object directories to hold the manifest's
// supported 50,000 IDs, including GitHub's per-entry URL overhead. Recursive
// file browsing uses a separate budget and never accepts a truncated response.
const TREE_RESPONSE_LIMIT=2*1024*1024, OBJECT_DIRECTORY_RESPONSE_LIMIT=20*1024*1024;
export type GitHubRequest={method:'GET';headers:Record<string,string>;credentials:'omit';redirect:'error';signal:AbortSignal};
export type GitHubFetch=(url:string,options:GitHubRequest)=>Promise<Pick<Response,'ok'|'status'|'redirected'|'url'|'headers'|'body'>>;
export type GitHubAccess={token:string;expectedPrivate:boolean;previewMedia?:boolean;expiresAt?:number;onClose?:(failure:ConnectionFailure)=>void};
export async function githubSource(fetch:GitHubFetch,name:string,signal:AbortSignal,access:GitHubAccess,expectedIdentity?:string):Promise<Source>{
 let token:string|undefined=appAccessToken(access.token);
 if(signal.aborted)throw Error('Snapshot connection closed');
 const normalized=repositoryName(name),[owner,repository]=normalized.split('/');
 const session=new AbortController();const {expiresAt,onClose}=access;let expiry:ReturnType<typeof setTimeout>|undefined;const close=(failure=new ConnectionFailure('session','Snapshot connection closed'))=>{if(session.signal.aborted)return;token=undefined;if(expiry!==undefined)clearTimeout(expiry);session.abort();onClose?.(failure);};const abortSession=()=>close();signal.addEventListener('abort',abortSession,{once:true});if(expiresAt!==undefined)expiry=setTimeout(abortSession,Math.max(0,expiresAt-Date.now()));
 const base='https://api.github.com/repos/'+encodeURIComponent(owner)+'/'+encodeURIComponent(repository);let requests=0;
 function assertOpen(){if(expiresAt!==undefined&&Date.now()>=expiresAt)close();if(signal.aborted||session.signal.aborted)throw Error('Snapshot connection closed');}
 async function getBytes(suffix:string,cap:number,raw=false,cancel?:AbortSignal):Promise<Uint8Array>{
  const stage=requestStage(suffix);assertOpen();if(++requests>256)throw new ConnectionFailure(stage,'Request budget reached; reconnect later');
  const controller=new AbortController(),abort=()=>controller.abort();session.signal.addEventListener('abort',abort,{once:true});cancel?.addEventListener('abort',abort,{once:true});let timedOut=false;const timer=setTimeout(()=>{timedOut=true;abort();},cancel?60000:15000);if(session.signal.aborted||cancel?.aborted)abort();
  try{
   const url=base+suffix,headers:Record<string,string>={Accept:raw?'application/vnd.github.raw+json':'application/vnd.github+json','X-GitHub-Api-Version':'2022-11-28'};
   if(!token)throw Error('Snapshot connection closed');headers.Authorization='Bearer '+token;headers['Cache-Control']='no-store';
   let r:Awaited<ReturnType<GitHubFetch>>;
   try{r=await fetch(url,{method:'GET',headers,credentials:'omit',redirect:'error',signal:controller.signal});}catch{if(session.signal.aborted)assertOpen();throw new ConnectionFailure(stage,timedOut?'GitHub request timed out':'GitHub request failed or was canceled');}
   if(r.redirected||r.url!==url) {const failure=new ConnectionFailure(stage,'Unexpected GitHub response URL');close(failure);throw failure;}
   if(!r.ok){const failure=new ConnectionFailure(stage,r.status===401?'GitHub authentication failed':r.status===403||r.status===429?'GitHub rate limit or denied':r.status===404?'Repository or content unavailable':'GitHub request failed',r.status);if([401,403,404].includes(r.status))close(failure);throw failure;}
   const declared=r.headers.get('content-length');if(declared!==null&&Number(declared)>cap)throw Error('Response limit exceeded');
   if(!r.body)throw Error('Streaming unavailable');const reader=r.body.getReader();const chunks:Uint8Array[]=[];let len=0;
   try{while(true){let chunk:Awaited<ReturnType<typeof reader.read>>;try{chunk=await reader.read();}catch{throw Error('GitHub response interrupted');}const {done,value}=chunk;if(done)break;if(value){len+=value.byteLength;if(len>cap)throw Error('Response limit exceeded');chunks.push(value);}}}finally{controller.abort();try{await reader.cancel();}catch{/* already closed */}}
   if(timedOut)throw new ConnectionFailure(stage,'GitHub request timed out');const bytes=new Uint8Array(len);let at=0;for(const c of chunks){bytes.set(c,at);at+=c.length;}assertOpen();return bytes;
  }catch(e){if(timedOut)throw new ConnectionFailure(stage,'GitHub request timed out');throw connectionFailure(e,stage);}finally{clearTimeout(timer);cancel?.removeEventListener("abort",abort);session.signal.removeEventListener('abort',abort);controller.abort();}
 }
 async function get(suffix:string,cap:number){const stage=requestStage(suffix),s=decodeUtf8(await getBytes(suffix,cap));if(s===undefined)throw new ConnectionFailure(stage,'Invalid UTF-8');try{return JSON.parse(s) as unknown;}catch{throw new ConnectionFailure(stage,'Invalid GitHub JSON response');}}
 let setupStage:ConnectionStage='repository';
 try{
 const meta=dict(await get('',256*1024));if(meta.private!==access.expectedPrivate||typeof meta.id!=='number'||!Number.isSafeInteger(meta.id)||meta.id<1)throw Error('Repository visibility or identity does not match the connection');
 if((typeof meta.full_name!=='string'||meta.full_name.toLowerCase()!==normalized))throw Error('Repository name does not match the selected connection');
 checkRepositoryIdentity(expectedIdentity,'repo-'+meta.id);
 // Resolve the exact branch we display, even if the default changes between requests.
 const defaultBranch=meta.default_branch==null?undefined:str(meta.default_branch);
 if(defaultBranch && /[\s\p{Cc}\p{Bidi_Control}]/u.test(defaultBranch))throw Error('Expected text');
 const ref=defaultBranch?"&sha="+encodeURIComponent(defaultBranch).replace(/'/g,'%27'):'';
 setupStage='commit';
 const commits=list(await get('/commits?per_page=1'+ref,256*1024));if(!commits.length)throw Error('Empty repository');const sha=str(commits[0].sha),treeSha=str(dict(dict(commits[0].commit).tree).sha);
 const format=gitObjectFormat(sha);if(!format||!isGitObjectId(treeSha,format))throw Error('Invalid snapshot');
 type Node={path:string;sha:string;type:string;mode:string;size?:number};
 const trees=new Map<string,Promise<Map<string,Node>>>(),blobs=new Map<string,Promise<Uint8Array>>();let retained=0,totalNodes=0;const objectDirectories=new Set<string>();let allPaths:Promise<readonly string[]>|undefined;
 session.signal.addEventListener('abort',()=>{trees.clear();blobs.clear();allPaths=undefined;retained=0;totalNodes=0;},{once:true});
 function tree(hash:string){assertOpen();let pending=trees.get(hash);if(!pending){pending=(async()=>{const t=dict(await get('/git/trees/'+hash,objectDirectories.has(hash)?OBJECT_DIRECTORY_RESPONSE_LIMIT:TREE_RESPONSE_LIMIT));if(t.truncated!==false)throw Error('Directory incomplete');const result=new Map<string,Node>();for(const e of list(t.tree)){const path=str(e.path),sha=str(e.sha),type=str(e.type),mode=str(e.mode);if(!safePath(path)||path.includes('/')||!isGitObjectId(sha,format)||result.has(path))throw Error('Invalid directory entry');result.set(path,{path,sha,type,mode,size:typeof e.size==='number'?e.size:undefined});if(result.size>(objectDirectories.has(hash)?50000:20000))throw Error('Directory entry budget exceeded');}if(totalNodes+result.size>75000)throw Error('Directory cache budget exceeded');totalNodes+=result.size;return result;})().catch(e=>{throw connectionFailure(e,'tree');});trees.set(hash,pending);pending.catch(()=>trees.delete(hash));}return pending;}
 async function locate(path:string){assertOpen();if(!safePath(path))throw Error('Unsafe path');const parts=path.split('/');let hash=treeSha;for(let i=0;i<parts.length;i++){const e=(await tree(hash)).get(parts[i]);assertOpen();if(!e)return undefined;if(i===parts.length-1){if(e.type!=='blob'||!['100644','100755'].includes(e.mode))throw Error('Not a regular file');return e;}if(e.type!=='tree'||e.mode!=='040000')throw Error('Not a regular directory');hash=e.sha;}}
 async function readBytes(path:string){const cap=path==='brain.json'?4*1024*1024:524288;const e=await locate(path);if(!e||e.size===undefined||!Number.isSafeInteger(e.size)||e.size<0||e.size>cap)throw Error('File unavailable or too large');let pending=blobs.get(e.sha);if(!pending){const size=e.size;pending=(async()=>{assertOpen();const bytes=await getBytes('/git/blobs/'+e.sha,cap,true);assertOpen();if(bytes.length!==size)throw Error('Blob size mismatch');if(!matchesGitBlob(bytes,e.sha,format))throw Error('Git blob integrity mismatch');return bytes;})().catch(e=>{throw connectionFailure(e,'blob');});if(blobs.size<1024&&retained+size<=8*1024*1024){retained+=size;blobs.set(e.sha,pending);pending.catch(()=>{if(blobs.delete(e.sha))retained-=size;});}}const bytes=await pending;assertOpen();if(bytes.length!==e.size)throw Error('Blob size mismatch');return bytes.slice();}
 function listPaths(){assertOpen();if(!allPaths){allPaths=(async()=>{const t=dict(await get('/git/trees/'+treeSha+'?recursive=1',16*1024*1024));if(t.truncated!==false)throw Error('Repository tree incomplete');const result:string[]=[];for(const e of list(t.tree)){if(!isGitObjectId(e.sha,format))throw new ConnectionFailure('tree','Invalid directory entry');if(e.type==='blob'&&['100644','100755'].includes(String(e.mode))&&typeof e.path==='string'&&safePath(e.path))result.push(e.path);if(result.length>40000)throw Error('File browser limit exceeded');}return result;})();allPaths.catch(()=>{allPaths=undefined;});}return allPaths.then(paths=>{assertOpen();return paths;});}
 setupStage='tree';
 const root=await tree(treeSha);
 function declareObjectRoots(roots:ReadonlySet<string>){
  assertOpen();
  for(const name of roots){
   const dir=root.get(name);
   if(dir?.type==='tree'&&dir.mode==='040000')objectDirectories.add(dir.sha);
  }
 }
 declareObjectRoots(new Set(['objects']));
 return {
  key:normalized+'@'+sha,identity:'repo-'+meta.id,label:normalized,defaultBranch,
  sessionOnly:true,reuseIndex:false,mediaSession:access.previewMedia?session.signal:undefined,
  diagnostics:()=>({requests,requestLimit:256}),
  modelSession:session.signal,
  async readModel(path,cancel,remainingBytes=16*1024*1024){
   if(!Number.isSafeInteger(remainingBytes)||remainingBytes<20)throw Error('Model unavailable');
   const cap=Math.min(16*1024*1024,remainingBytes);
   if(cancel.aborted||!safePath(path))throw Error('Model unavailable');
   const e=await locate(path);
   if(!e||e.size===undefined||!Number.isSafeInteger(e.size)||e.size<20||e.size>cap||cancel.aborted)throw Error('Model unavailable');
   // A user-initiated preview is scoped to this immutable tree, never the text cache.
   const bytes=await getBytes('/git/blobs/'+e.sha,e.size,true,cancel);
   assertOpen();
   if(cancel.aborted||bytes.length!==e.size||!matchesGitBlob(bytes,e.sha,format))throw Error('Model integrity mismatch');
   return bytes;
  },
  paths:[...root.keys()],declareObjectRoots,has:async path=>!!await locate(path),listPaths,readBytes,
  async read(path){const s=decodeUtf8(await readBytes(path));if(s===undefined)throw Error('Invalid UTF-8');return s;}
 };
 }catch(e){const failure=connectionFailure(e,setupStage);close(failure);signal.removeEventListener('abort',abortSession);throw failure;}
}
