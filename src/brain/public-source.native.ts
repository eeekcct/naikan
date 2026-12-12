import { fetch } from 'expo/fetch';
import { decodeUtf8 } from '../core/config-input';
import { dict,list,str,safePath,type Source } from './model';
export const publicAvailable=true;
const SHA=/^[a-f0-9]{40}$/;
export async function publicSource(name:string,signal:AbortSignal):Promise<Source>{
 const m=/^([A-Za-z0-9][A-Za-z0-9-]{0,38})\/([A-Za-z0-9_.-]{1,100})$/.exec(name.trim());if(!m||['.','..'].includes(m[2]))throw Error('Enter owner/repository');
 const base='https://api.github.com/repos/'+encodeURIComponent(m[1])+'/'+encodeURIComponent(m[2]);let requests=0;
 async function get(suffix:string,cap:number,raw=false):Promise<string>{
  if(++requests>48)throw Error('Request budget reached; reconnect later');
  const controller=new AbortController(),abort=()=>controller.abort();signal.addEventListener('abort',abort,{once:true});const timer=setTimeout(abort,15000);if(signal.aborted)abort();
  try{
   const r=await fetch(base+suffix,{method:'GET',headers:{Accept:raw?'application/vnd.github.raw+json':'application/vnd.github+json','X-GitHub-Api-Version':'2022-11-28'},credentials:'omit',redirect:'error',signal:controller.signal});
   if(!r.ok||r.redirected)throw Error(r.status===403||r.status===429?'GitHub rate limit or denied':'Public request failed');
   const declared=r.headers.get('content-length');if(declared!==null&&Number(declared)>cap)throw Error('Response limit exceeded');
   if(!r.body)throw Error('Streaming unavailable');const reader=r.body.getReader();const chunks:Uint8Array[]=[];let len=0;
   try{while(true){const {done,value}=await reader.read();if(done)break;if(value){len+=value.byteLength;if(len>cap)throw Error('Response limit exceeded');chunks.push(value);}}}finally{controller.abort();try{await reader.cancel();}catch{/* already closed */}}
   const bytes=new Uint8Array(len);let at=0;for(const c of chunks){bytes.set(c,at);at+=c.length;}const s=decodeUtf8(bytes);if(s===undefined)throw Error('Unsupported binary content');return s;
  }finally{clearTimeout(timer);signal.removeEventListener('abort',abort);controller.abort();}
 }
 const meta=dict(JSON.parse(await get('',256*1024)));if(meta.private!==false||typeof meta.id!=='number'||!Number.isSafeInteger(meta.id)||meta.id<1)throw Error('Only public repositories with valid identity are supported');
 const commits=list(JSON.parse(await get('/commits?per_page=1',256*1024)));if(!commits.length)throw Error('Empty repository');const sha=str(commits[0].sha),treeSha=str(dict(dict(commits[0].commit).tree).sha);
 if(!SHA.test(sha)||!SHA.test(treeSha))throw Error('Invalid snapshot');
 const tree=dict(JSON.parse(await get('/git/trees/'+treeSha+'?recursive=1',2*1024*1024)));if(tree.truncated!==false)throw Error('Repository tree incomplete');
 const files=new Map<string,{sha:string;size:number}>();for(const e of list(tree.tree)){if(e.type!=='blob'||!['100644','100755'].includes(String(e.mode)))continue;const path=str(e.path),hash=str(e.sha);if(!safePath(path)||!SHA.test(hash)||typeof e.size!=='number'||!Number.isSafeInteger(e.size)||e.size<0)continue;if(files.has(path))throw Error('Duplicate file');files.set(path,{sha:hash,size:e.size});if(files.size>5000)throw Error('Tree limit exceeded');}
 return {key:m[1]+'/'+m[2]+'@'+sha,identity:'repo-'+meta.id,label:m[1]+'/'+m[2],paths:[...files.keys()],async read(path){const e=files.get(path);if(!e||e.size>524288)throw Error('File unavailable or too large');return get('/git/blobs/'+e.sha,524288,true);}};
}
