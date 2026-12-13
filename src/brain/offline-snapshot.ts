import {decodeUtf8} from '../core/config-input';
import {matchesGitBlob} from './blob-cache';
import {sha256} from './hash';
import {checkRepositoryIdentity,repositoryName} from './source-registry';
import {dict,list,str,safePath,utf8,openBrain,parse,type Brain,type Source} from './model';
const FILE_LIMIT=512*1024, TOTAL=4*1024*1024, COUNT=256, RECORD_LIMIT=2*TOTAL+256*1024;
import {gitObjectFormat,isGitObjectId} from './git-object-id';
const hex=(bytes:Uint8Array)=>Array.from(bytes,x=>x.toString(16).padStart(2,'0')).join('');
function unhex(text:string){if(text.length>FILE_LIMIT*2||text.length%2||/[^0-9a-f]/.test(text))throw Error('Invalid offline file');const out=new Uint8Array(text.length/2);for(let i=0;i<out.length;i++)out[i]=parseInt(text.slice(i*2,i*2+2),16);return out;}
function open(signal:AbortSignal){if(signal.aborted)throw Error('Snapshot connection closed');}
export type Scope={name:string;identity:string};
type StoredFile={path:string;hex:string;sha256:string};
function scope(source:Source){
 if(source.private||source.reuseIndex===false||!source.readBytes)throw Error('Offline snapshots require a public online source');
 const identity=checkRepositoryIdentity(undefined,source.identity),name=repositoryName(source.label),commit=source.key.slice(name.length+1);
 if(!isGitObjectId(commit)||source.key!==name+'@'+commit)throw Error('Invalid pinned source');
 return {identity,name,commit};
}
export async function capturePublicSnapshot(source:Source,paths:readonly string[],signal:AbortSignal,previous?:Source){
 const info=scope(source);open(signal);
 if(paths.length>COUNT||new Set(paths).size!==paths.length||!paths.includes('brain.json')||paths.some(p=>!safePath(p)))throw Error('Invalid offline file selection');
 const files:StoredFile[]=[];let total=0;
 const reusable=previous&&!previous.private&&previous.key.startsWith('offline:')&&previous.identity===info.identity&&previous.label===info.name&&previous.readBytes&&source.blobInfo?previous:undefined;
 for(const path of paths){
  open(signal);let bytes:Uint8Array|undefined;
  if(reusable&&reusable.paths.includes(path)){
   const descriptor=await source.blobInfo!(path);open(signal);
   if(descriptor){if(!isGitObjectId(descriptor.sha,gitObjectFormat(info.commit)))throw Error('Invalid offline blob identity');const old=await reusable.readBytes!(path);open(signal);if(old.length===descriptor.size&&matchesGitBlob(old,descriptor.sha,gitObjectFormat(info.commit)))bytes=old;}
  }
  bytes??=await source.readBytes!(path);open(signal);
  total+=bytes.length;if(bytes.length>FILE_LIMIT||total>TOTAL)throw Error('Offline snapshot size limit');
  files.push({path,hex:hex(bytes),sha256:sha256(bytes)});
 }
 const payload=JSON.stringify({version:1,...info,capturedAt:Date.now(),files}),record=JSON.stringify({payload,digest:sha256(utf8(payload))});
 // Ensure all manifest/index metadata needed to open the snapshot is available.
 await restorePublicSnapshot(record,info,signal);open(signal);return record;
}
export async function restorePublicSnapshot(record:string,expected:Scope,signal:AbortSignal){
 open(signal);if(record.length>RECORD_LIMIT)throw Error('Offline record size limit');
 const envelope=dict(JSON.parse(record)),payload=str(envelope.payload);
 if(sha256(utf8(payload))!==envelope.digest)throw Error('Offline snapshot checksum mismatch');
 const data=dict(JSON.parse(payload)),name=repositoryName(str(data.name)),identity=checkRepositoryIdentity(expected.identity,str(data.identity)),commit=str(data.commit),capturedAt=data.capturedAt;
 if(data.version!==1||name!==repositoryName(expected.name)||!isGitObjectId(commit)||typeof capturedAt!=='number'||!Number.isSafeInteger(capturedAt)||capturedAt<0||capturedAt>8640000000000000)throw Error('Invalid offline snapshot identity');
 const rows=list(data.files);if(rows.length>COUNT)throw Error('Offline file count limit');
 const files=new Map<string,Uint8Array>();let total=0;
 for(const row of rows){
  const path=str(row.path);if(!safePath(path)||files.has(path)||typeof row.hex!=='string')throw Error('Invalid offline file');
  const bytes=unhex(row.hex);total+=bytes.length;
  if(total>TOTAL||sha256(bytes)!==row.sha256)throw Error('Offline file checksum or size mismatch');
  files.set(path,bytes);
 }
 if(!files.has('brain.json'))throw Error('Offline manifest unavailable');
 signal.addEventListener('abort',()=>files.clear(),{once:true});
 const readBytes=async(path:string)=>{open(signal);const bytes=files.get(path);if(!bytes)throw Error('Content not downloaded for offline viewing');return bytes.slice();};
 const source:Source={key:'offline:'+name+'@'+commit,identity,label:name,reuseIndex:false,paths:[...files.keys()],async has(path){open(signal);if(files.has(path))return true;throw Error('Content not downloaded for offline viewing');},async listPaths(){throw Error('Full repository listing unavailable offline');},readBytes,async read(path){const value=decodeUtf8(await readBytes(path));if(value===undefined)throw Error('Invalid UTF-8');return value;}};
 const brain=await openBrain(source);open(signal);if(!brain)throw Error('Offline Brain unavailable');
 return {source,brain,commit,capturedAt,partial:true as const};
}
// Storage is injected by the platform integration. Checksums detect corruption,
// not malicious rewriting or proof that a repository remains public.
export type SnapshotStore={read(key:string):Promise<string|null>;replace(key:string,record:string):Promise<void>;remove(key:string):Promise<void>};
export async function savePublicSnapshot(store:SnapshotStore,source:Source,paths:readonly string[],signal:AbortSignal,previous?:Source){
 const info=scope(source),record=await capturePublicSnapshot(source,paths,signal,previous);open(signal);
 // replace must be atomic; callers must serialize save/remove operations.
 await store.replace(info.identity,record);
}
export async function loadPublicSnapshot(store:SnapshotStore,expected:Scope,signal:AbortSignal){
 open(signal);checkRepositoryIdentity(undefined,expected.identity);
 const raw=await store.read(expected.identity);open(signal);
 return raw===null?null:restorePublicSnapshot(raw,expected,signal);
}

// Capture only mandatory metadata and previously fetched declared object files.
// No recursive listing, arbitrary file-browser content or remote downloads by URL.
export async function offlinePaths(b:Brain,signal:AbortSignal,previous?:Source){
 scope(b.source);open(signal);if(b.invalid)throw Error('Snapshot index invalid');
 const manifest=parse(await b.source.read('brain.json'));open(signal);if(b.invalid)throw Error('Snapshot index invalid');
 const acquired=new Set(b.source.acquiredPaths?.()??[]),paths=new Set<string>(['brain.json']);
 if(previous&&!previous.private&&previous.identity===b.source.identity&&previous.label===b.source.label&&previous.key.startsWith('offline:'))for(const path of previous.paths)acquired.add(path);
 if(manifest.index!==undefined){for(const row of list(dict(manifest.index).shards))paths.add(str(row.path));}
 else for(const id of [...b.objects.keys(),...b.redirects.keys()])paths.add('objects/'+id+'/object.json');
 for(const obj of b.objects.values()){
  const meta='objects/'+obj.id+'/object.json';
  if(acquired.has(meta))paths.add(meta);
  for(const c of obj.content){const path='objects/'+obj.id+'/'+c.path;if(acquired.has(path)){paths.add(meta);paths.add(path);}}
 }
 if(paths.size>COUNT)throw Error('Offline file count limit');
 return [...paths];
}

// Explicit update only: resolve current live metadata first, never use an offline
// copy as proof of current public authorization or silently substitute old content.
export async function updatePublicSnapshot(store:SnapshotStore,b:Brain,signal:AbortSignal){
 const info=scope(b.source);open(signal);
 let previous:Awaited<ReturnType<typeof loadPublicSnapshot>>=null;
 try{previous=await loadPublicSnapshot(store,info,signal);}catch{/* invalid copy is never reused */}
 open(signal);
 const paths=await offlinePaths(b,signal,previous?.source);
 await savePublicSnapshot(store,b.source,paths,signal,previous?.source);
}
