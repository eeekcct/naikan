import {GRAPH,ENTITY,EVENT,record} from './graph-profiles';
import {sha256} from './hash';
import {categoryMarker} from './taxonomy';
import {arr,dict,isId,parse,str,type Dict,type Source} from './model';
import {decodeUtf8} from '../core/config-input';
export type Descriptor={sha256:string;size:number};
export type Entry=Descriptor&{metadata:Dict};
const CAP=512*1024, TOTAL=16*1024*1024, INDEX_BYTES=32*1024*1024;
export async function exactBytes(s:Source,p:string){if(!s.readBytes)throw Error('Indexed sources must provide exact bytes');return s.readBytes(p);}
export function decode(bytes:Uint8Array){const text=decodeUtf8(bytes);if(text===undefined)throw Error('Invalid UTF-8');return text;}
export function descriptor(v:Dict):Descriptor{const hash=str(v.sha256),size=v.size;if(hash.length!==64||!/^[0-9a-f]{64}$/.test(hash)||typeof size!=='number'||!Number.isSafeInteger(size)||size<1||size>CAP)throw Error('Invalid or oversized descriptor');return {sha256:hash,size};}
export function verifyBytes(bytes:Uint8Array,d:Descriptor){if(bytes.byteLength!==d.size||sha256(bytes)!==d.sha256)throw Error('Index integrity mismatch');}
const cache=new Map<string,Uint8Array>();let used=0,generation=0;
function put(key:string,bytes:Uint8Array){if(cache.has(key))return;while(used+bytes.length>TOTAL&&cache.size){const first=cache.keys().next().value!;used-=cache.get(first)!.length;cache.delete(first);}cache.set(key,bytes);used+=bytes.length;}
export const clearIndexCache=()=>{cache.clear();used=0;generation++;};
export async function readIndex(source:Source,m:Dict,members:string[]):Promise<Map<string,Entry>>{
 const epoch=generation,graph=Array.isArray(m.required_features)&&m.required_features.includes(GRAPH);
 if(!source.readBytes)throw Error('Indexed sources must provide exact bytes');
 const index=dict(m.index);if(index.version!==1)throw Error('Unsupported index version');
 const shards=arr(index.shards).map(dict);if(shards.length>128)throw Error('Index shard limit: 128');const ids=new Set(members),entries=new Map<string,Entry>(),paths=new Set<string>();let bytesTotal=0;
 for(const shard of shards){const d=descriptor(shard),path=str(shard.path);if(!/^index\/[a-z0-9][a-z0-9-]{0,63}\.json$/.test(path)||!path.endsWith('.json')||paths.has(path))throw Error('Invalid index path');paths.add(path);bytesTotal+=d.size;if(bytesTotal>INDEX_BYTES)throw Error('Index byte budget exceeded');
 const key=epoch===generation&&!source.sessionOnly&&source.identity&&source.reuseIndex!==false?source.identity+':'+str(m.id)+':'+str(m.version)+':'+d.sha256:undefined;
 let bytes=key?cache.get(key):undefined;if(!bytes){bytes=await exactBytes(source,path);verifyBytes(bytes,d);if(key&&epoch===generation)put(key,bytes);}else verifyBytes(bytes,d);
 const data=parse(decode(bytes));if(data.version!==1)throw Error('Unsupported shard version');const rows=arr(data.entries);if(rows.length!==shard.count||rows.length<1)throw Error('Index count mismatch');let last='';
 for(const row of rows){const e=dict(row),meta=dict(e.metadata),id=meta.id;if(!isId(id)||!ids.has(id)||entries.has(id)||id<=last)throw Error('Index membership or order mismatch');last=id;if(stable(metadata(meta,graph))!==stable(meta))throw Error('Invalid index metadata projection');entries.set(id,{...descriptor(e),metadata:meta});}}
 if(entries.size!==ids.size)throw Error('Incomplete index');return entries;
}
const fields=['id','type','title','revision','status','created_at','updated_at','language','summary','tags','aliases','scope','temporal','content','relations','history','lifecycle','derivation','classifications'];
export function metadata(raw:Dict,graph=false):Dict{if(raw.type==='redirect')return raw;const result:Dict={};for(const k of fields)if(Object.hasOwn(raw,k))result[k]=raw[k];const marker=categoryMarker(raw);if(marker)result.profiles={'brain:taxonomy':marker};
 if(graph&&Array.isArray(raw.relations)){
   result.relations=raw.relations.map(edge=>{
     if(!record(edge)||!Object.hasOwn(edge,'evidence'))return edge;
     const projected:Dict={...edge,qualified:true};
     delete projected.evidence;
     return projected;
   });
 }
 if(graph&&record(raw.profiles)){
   const profiles:Dict=marker?{'brain:taxonomy':marker}:{};
   for(const key of [ENTITY,EVENT])if(Object.hasOwn(raw.profiles,key))profiles[key]=raw.profiles[key];
   if(Object.keys(profiles).length)result.profiles=profiles;
 }
 if(['collection','page','dataset'].includes(String(raw.type)))result.data=raw.data;else if(raw.type==='work'){if(raw.content!==undefined)result.content=arr(raw.content).filter(c=>dict(c).role!=='chapter');const data=dict(raw.data);result.data=Object.hasOwn(data,'shelf')?{shelf:data.shelf}:{};}return result;}
function stable(x:unknown):string{if(Array.isArray(x))return '['+x.map(stable).join(',')+']';if(x&&typeof x==='object'){const o=dict(x);return '{'+Object.keys(o).sort().map(k=>JSON.stringify(k)+':'+stable(o[k])).join(',')+'}';}return JSON.stringify(x)??'null';}
export function verifyMetadata(raw:Dict,entry:Entry,graph=false){if(stable(metadata(raw,graph))!==stable(entry.metadata))throw Error('Indexed metadata does not match canonical object');}
