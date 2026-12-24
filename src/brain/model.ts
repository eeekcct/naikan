import {DOMAINS,checkDomains,checkObjectDomains} from './domains';
import {LINKED,WEB,checkFeatures,relation,validateLinked,type Relation} from './linked-relations';
import {GRAPH,checkGraphProfiles,record} from './graph-profiles';
import {compareInstants} from './instant';
import { ROOTS, CHAPTERS, PARTS, PAGING, objectPath, rootsFor, readMembers, restoreParts } from './storage';
import { checkChapters } from './chapters';
import { scanJson } from '../core/config-input';
import {readIndex,exactBytes,decode,verifyBytes,verifyMetadata,type Entry} from './index-cache';
import {Taxonomy,TAXONOMY_FEATURE} from './taxonomy';
export const VERSION='0.1.0-draft';
export type Source={key:string;identity?:string;defaultBranch?:string;reuseIndex?:boolean;sessionOnly?:boolean;mediaSession?:AbortSignal;label:string;paths:readonly string[];declareObjectRoots?(roots:ReadonlySet<string>):void;has?(path:string):Promise<boolean>;listPaths?():Promise<readonly string[]>;diagnostics?():{requests:number;requestLimit:number};acquiredPaths?():readonly string[];modelSession?:AbortSignal;readModel?(path:string,signal:AbortSignal,remainingBytes?:number):Promise<Uint8Array>;readBytes?(path:string):Promise<Uint8Array>;read(path:string):Promise<string>};
export type Dict=Record<string,unknown>;
export type Content={role:string;path:string;media_type:string};
export type Obj={id:string;type:string;title:string;revision:number;status:string;summary?:string;tags:string[];aliases:string[];data:Dict;content:Content[];relations:Relation[];raw:Dict};
export type Brain={redirectRevisions?:Map<string,number>;usagePacks?:boolean;unavailableHome?:number;unavailableRedirects?:number;roots:Map<string,string>;features:string[];taxonomy:Taxonomy;source:Source;id:string;title:string;objects:Map<string,Obj>;redirects:Map<string,string>;home:string[];tombstones:Set<string>;entryPoints?:EntryPoint[];index?:Map<string,Entry>;full:Map<string,Promise<Obj>>;fullBytes:number;invalid?:boolean;onInvalid?:()=>void};
export type View=Dict&{kind:string};
export type EntryPoint={unavailable?:"target"|"view"|"projection";id:string;label:string;target:string;view?:string;projection?:string};
export function dict(v:unknown):Dict{if(!v||typeof v!=='object'||Array.isArray(v))throw Error('Expected object');return v as Dict;}
export function str(v:unknown):string{if(typeof v!=='string'||!v.length)throw Error('Expected text');return v;}
export function arr(v:unknown):unknown[]{if(!Array.isArray(v))throw Error('Expected array');return v;}
export function list(v:unknown):Dict[]{return arr(v).map(dict);}
const strings=(v:unknown)=>v===undefined?[]:arr(v).map(str);
export const isId=(v:unknown):v is string=>typeof v==='string'&&/^[a-z0-9][a-z0-9-]{0,63}$/.test(v)&&!v.endsWith('\n');
function ids(v:unknown):string[]{const a=arr(v);if(!a.every(isId)||new Set(a).size!==a.length)throw Error('Invalid IDs');return a;}
export function safePath(p:string):boolean{return p.length<=512&&p.split('/').every(s=>s&&s!=='.'&&s!=='..'&&!/[\\:\u0000-\u001f\u007f]/.test(s));}
export function parseManifest(s:string):Dict{return parseDocument(s,4*1024*1024,150000);}
export function parse(s:string):Dict{return parseDocument(s,524288,100000);}
function parseDocument(s:string,limit:number,nodes:number):Dict{if(s.length>limit||scanJson(s))throw Error('Invalid or oversized JSON');const d=dict(JSON.parse(s));const todo:{value:unknown;depth:number}[]=[{value:d,depth:0}];let n=0;while(todo.length){const {value:x,depth}=todo.pop()!;if(++n>nodes||depth>64)throw Error('JSON too complex');if(typeof x==='number'&&!Number.isFinite(x))throw Error('Invalid number');if(x&&typeof x==='object')for(const y of Object.values(x))todo.push({value:y,depth:depth+1});}return d;}
export function utf8(s:string):Uint8Array{const bytes:number[]=[];for(const c of s){let n=c.codePointAt(0)!;if(n>=0xd800&&n<=0xdfff)n=0xfffd;if(n<128)bytes.push(n);else if(n<2048)bytes.push(192|(n>>6),128|(n&63));else if(n<65536)bytes.push(224|(n>>12),128|((n>>6)&63),128|(n&63));else bytes.push(240|(n>>18),128|((n>>12)&63),128|((n>>6)&63),128|(n&63));}return new Uint8Array(bytes);}
export const canonical=(b:Pick<Brain,'objects'|'redirects'>,id:string)=>b.objects.get(b.redirects.get(id)??id);
export const active=(b:Brain)=>[...b.objects.values()].filter(o=>o.status==='active');
const types=new Set(['record','concept','claim','experience','decision','preference','project','work','dataset','asset','collection','page']);
export async function openBrain(source:Source,expectedId?:string):Promise<Brain|null>{
 if(!(source.has?await source.has('brain.json'):source.paths.includes('brain.json')))return null;
 const m=parseManifest(await source.read('brain.json'));if(m.protocol!=='brain'||m.version!==VERSION||!isId(m.id))throw Error('Unsupported Brain manifest');
 const features=strings(m.required_features);if(new Set(features).size!==features.length)throw Error('Duplicate required feature');const unsupported=features.filter(f=>![...DOMAINS,...LINKED,GRAPH,TAXONOMY_FEATURE,ROOTS,CHAPTERS,PARTS,PAGING].includes(f));if(unsupported.length)throw Error('Unsupported required feature: '+unsupported.join(', '));
 if(expectedId!==undefined&&expectedId!==m.id)throw Error('Unexpected Brain identity');
 checkFeatures(features);
 checkDomains(features);
 const paged=await readMembers(source,m,features);
 const members=ids(m.objects);
 const roots=rootsFor(m,new Set(members),features);
 if(!paged.size && members.length>(m.index===undefined?32:50000))throw Error('Object budget exceeded; generate a bounded portable index');
 const base:Omit<Brain,'taxonomy'>={source,roots,features,id:m.id,title:str(m.title),objects:new Map(),redirects:new Map(),home:[],full:new Map(),fullBytes:0,tombstones:new Set(m.tombstones===undefined?[]:ids(m.tombstones))};
 source.declareObjectRoots?.(new Set(roots.values()));
 if(m.index!==undefined)base.index=await readIndex(source,m,members);
 if(base.index&&features.includes(GRAPH)&&record(m.extensions)&&m.extensions['org.brain-tools:usage-packs']===1)
   base.usagePacks=true;
 for(const id of members){
  if(base.tombstones.has(id))throw Error('Live/tombstone overlap');
  const path=objectPath(base,id,'object.json');
  let raw=base.index?.get(id)?.metadata;
  const expected=paged.get(id);
  if(expected){
   const bytes=await exactBytes(source,path);
   verifyBytes(bytes,expected);
   raw=parse(decode(bytes));
  }
  raw??=parse(await source.read(path));
  if(raw.type==='dataset'){
   const data=dict(raw.data);
   if(('parts' in data || 'part_tree' in data) && !features.includes(PARTS))throw Error('Undeclared dataset parts');
   if('part_tree' in data){
    if(!expected)throw Error('Undeclared paged dataset');
    await restoreParts(source,raw);
   }else if(expected && 'parts' in data)throw Error('Expected paged dataset');
  }
  if(raw.id!==id||typeof raw.revision!=='number'||!Number.isSafeInteger(raw.revision)||raw.revision<1)throw Error('Invalid object identity');
  if(raw.type==='redirect'){if(Object.keys(raw).some(k=>!['id','type','target','revision'].includes(k)))throw Error('Invalid redirect fields');if(!isId(raw.target))throw Error('Invalid redirect');base.redirects.set(id,raw.target);
    // Provenance can pin the revision of this ID before it was redirected.
    (base.redirectRevisions??=new Map()).set(id,raw.revision);
    continue;
  }
  base.objects.set(id,parseObject(id,raw,features,!!base.index));
 }
 for(const [from,to] of base.redirects)if(!base.objects.has(to)){
   base.redirects.delete(from);
   base.unavailableRedirects=(base.unavailableRedirects??0)+1;
 }
 const b:Brain={...base,taxonomy:new Taxonomy(base,features.includes(TAXONOMY_FEATURE))};
 for(const obj of b.objects.values())validateLinked(b,obj,!!b.index);
 const home=m.home===undefined?active(b).filter(o=>['page','collection'].includes(o.type)).map(o=>o.id):ids(m.home);
 b.home=[...new Set(home.flatMap(id=>{
   const o=canonical(b,id);
   if(o&&['page','collection'].includes(o.type))return [o.id];
   b.unavailableHome=(b.unavailableHome??0)+1;return [];
 }))];
 if(m.entry_points!==undefined){const seen=new Set<string>();b.entryPoints=list(m.entry_points).map(e=>{if(!isId(e.id)||seen.has(e.id)||!isId(e.target)||typeof e.label!=='string'||!e.label.trim()||(e.view!==undefined&&!isId(e.view))||(e.projection!==undefined&&!isId(e.projection))||(e.view!==undefined&&e.projection!==undefined))throw Error('Invalid entry point');seen.add(e.id);const o=canonical(b,e.target);const unavailable=!o?'target':e.view!==undefined&&(o.type!=='collection'||!list(o.data.views??[]).some(v=>v.id===e.view))?'view':e.projection!==undefined&&(o.type!=='collection'||!list(o.data.projections??[]).some(v=>v.id===e.projection))?'projection':undefined;
 return {unavailable,id:e.id,label:e.label,target:e.target,...(typeof e.view==='string'?{view:e.view}:{}),...(typeof e.projection==='string'?{projection:e.projection}:{})};});}
 return b;
}
const objectFields=new Set(['id','type','title','revision','status','created_at','updated_at','language','summary','tags','aliases','scope','temporal','content','relations','provenance','data','retention','history','profiles','lifecycle','derivation','extensions','classifications']);
function parseObject(id:string,raw:Dict,features:string[],indexed=false):Obj{if(Object.keys(raw).some(k=>!objectFields.has(k)))throw Error('Unknown core object field');  const type=str(raw.type),status=str(raw.status);if(!types.has(type)||!['active','archived','superseded'].includes(status))throw Error('Unsupported object');
  const content=raw.content===undefined?[]:list(raw.content).map(c=>{const path=str(c.path);if(!safePath(path)||path==="object.json")throw Error('Unsafe content path');return {path,role:str(c.role),media_type:str(c.media_type)};});
  if(new Set(content.map(c=>c.path)).size!==content.length)throw Error('Duplicate content path');
  const relations=raw.relations===undefined?[]:list(raw.relations).map(r=>relation(r,features,indexed));
  const result={id,type,title:str(raw.title),revision:Number(raw.revision),status,summary:typeof raw.summary==='string'?raw.summary:undefined,tags:strings(raw.tags),aliases:strings(raw.aliases),data:raw.data===undefined?{}:dict(raw.data),content,relations,raw};
  checkGraphProfiles(raw,features.includes(GRAPH));
  checkObjectDomains(result,features);
  checkChapters(result,features.includes(CHAPTERS));
  return result;
}
// Both individual reads and batched reads verify the very same bytes.
export function verifiedObject(b:Brain,o:Obj,bytes:Uint8Array):Obj{
 const entry=b.index?.get(o.id);
 if(!entry||b.invalid)throw Error('Missing or invalid index entry');
 verifyBytes(bytes,entry);
 const raw=parse(decode(bytes));
 verifyMetadata(raw,entry,b.features.includes(GRAPH));
 const full=parseObject(o.id,raw,b.features);
 validateLinked(b,full);
 return full;
}
// The index omits optional profiles, including blueprints on projects without graph features.
export function detailObject(b:Brain,o:Obj):Promise<Obj>{
 const profiles=['work','asset','concept','project','record'].includes(o.type);
 const graph=b.features.includes(GRAPH)&&!['dataset','collection','page'].includes(o.type);
 return profiles||((b.features.includes(WEB)||graph)&&current(b,o))?fullObject(b,o):Promise.resolve(o);
}
// Keep at most 64 verified full metadata entries / 8 MiB of declared bytes.
export function fullObject(b:Brain,o:Obj):Promise<Obj>{
 if(b.invalid)return Promise.reject(Error('Snapshot index invalid; refresh required'));
 if(b.objects.get(o.id)?.revision!==o.revision)return Promise.reject(Error('Object is outside this snapshot'));
 if(!b.index)return Promise.resolve(b.objects.get(o.id)!);
 const existing=b.full.get(o.id);if(existing)return existing;
 const entry=b.index.get(o.id);if(!entry)return Promise.reject(Error('Missing index entry'));
 while(b.full.size>=64||b.fullBytes+entry.size>8*1024*1024){
  const first=b.full.keys().next().value;if(first===undefined)break;
  b.full.delete(first);b.fullBytes-=b.index.get(first)!.size;
 }
 const pending=(async()=>{
  const bytes=await exactBytes(b.source,objectPath(b,o.id,'object.json'));
  if(b.invalid)throw Error('Snapshot index invalid; refresh required');
  try{return verifiedObject(b,o,bytes);}
  catch(err){b.invalid=true;b.full.clear();b.fullBytes=0;b.onInvalid?.();throw err;}
 })();
 b.full.set(o.id,pending);b.fullBytes+=entry.size;
 pending.catch(()=>{if(b.full.get(o.id)===pending){b.full.delete(o.id);b.fullBytes-=entry.size;}});
 return pending;
}
export function search(b:Brain,q:string){if(b.invalid)throw Error('Snapshot index invalid');const words=q.normalize('NFKC').toLowerCase().trim().split(/\s+/).filter(Boolean);return active(b).filter(o=>{const hay=[o.title,o.id,o.type,o.summary??'',...o.tags,...o.aliases].join(' ').normalize('NFKC').toLowerCase();return words.every(w=>hay.includes(w));});}
export function cmp(a:string,b:string){const x=Array.from(a,s=>s.codePointAt(0)!),y=Array.from(b,s=>s.codePointAt(0)!);for(let i=0;i<Math.min(x.length,y.length);i++)if(x[i]!==y[i])return x[i]-y[i];return x.length-y.length;}
export function collection(b:Brain,o:Obj,overrideSort?:unknown){
 const result=collectionResult(b,o,overrideSort);
 if(result.missing||result.partialCategories)throw Error('Incomplete collection');
 return result.items;
}
export function collectionResult(b:Brain,o:Obj,overrideSort?:unknown){
 let missing=0;
if(b.invalid)throw Error('Snapshot index invalid');const q=dict(o.data.query??{});if(Object.keys(q).some(k=>!['ids','status','type','tags_all','tags_any','tags_none','sort','categories_all','categories_any','categories_none','include_descendants'].includes(k)))throw Error('Unsupported collection predicate');const eligible=b.taxonomy.select(q),wanted=q.ids===undefined?null:new Set(ids(q.ids).flatMap(id=>{const a=canonical(b,id);if(!a){missing++;return [];}return [a.id];}));const statuses=q.status===undefined?['active']:strings(q.status),types=q.type===undefined?null:strings(q.type),tags=strings(q.tags_all),anyTags=q.tags_any===undefined?null:strings(q.tags_any),excludedTags=strings(q.tags_none);
 const result=[...b.objects.values()].filter(a=>a.id!==o.id&&(!eligible||eligible.has(a.id))&&statuses.includes(a.status)&&(!wanted||wanted.has(a.id))&&(!types||types.includes(a.type))&&tags.every(t=>a.tags.includes(t))&&(!anyTags||anyTags.some(t=>a.tags.includes(t)))&&!excludedTags.some(t=>a.tags.includes(t)));
 if(overrideSort!==undefined||q.sort!==undefined){const s=dict(overrideSort??q.sort),field=str(s.field),dir=s.direction==='desc'?-1:1;const value=(a:Obj)=>field==='title'?a.title:['created_at','updated_at'].includes(field)?a.raw[field]:dict(a.raw.temporal??{})[field];
 result.sort((a,c)=>{const x=value(a),y=value(c);if(typeof x!=='string'||typeof y!=='string')return typeof x==='string'?-1:typeof y==='string'?1:cmp(a.id,c.id);const v=field==='title'?cmp(x,y):compareInstants(x,y);return (Number.isFinite(v)?v*dir:0)||cmp(a.id,c.id);});}else result.sort((a,c)=>cmp(a.id,c.id));return {items:result,missing,partialCategories:!!eligible&&b.taxonomy.incomplete};}
export const views=(o:Obj):View[]=>list(o.data.views).map(v=>({...v,kind:str(v.kind)}));
export async function content(b:Brain,o:Obj,c:Content){if(c.role==="chapter"||!o.content.includes(c)||!safePath(c.path))throw Error('Invalid content path');const canonical=await fullObject(b,o);if(b.invalid)throw Error('Snapshot index invalid');if(!canonical.content.some(f=>f.path===c.path&&f.role===c.role&&f.media_type===c.media_type))throw Error('Unverified content declaration');const text=await b.source.read(objectPath(b,o.id,c.path));if(b.invalid)throw Error('Snapshot index invalid');return text;}
export function current(b:Brain,o:Obj){const done=new Set<string>(),path=new Set<string>(),todo:{o:Obj;exit:boolean}[]=[{o,exit:false}];while(todo.length){const next=todo.pop()!,a=next.o;if(next.exit){path.delete(a.id);done.add(a.id);continue;}if(done.has(a.id))continue;if(path.has(a.id))return false;path.add(a.id);todo.push({o:a,exit:true});if(a.raw.derivation!==undefined)for(const s of list(dict(a.raw.derivation).sources)){if(!isId(s.object))return false;const n=b.objects.get(s.object);if(!n||n.revision!==s.revision)return false;todo.push({o:n,exit:false});}}return true;}
