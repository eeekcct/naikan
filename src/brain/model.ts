import { scanJson } from '../core/config-input';
export const VERSION='0.1.0-draft';
export type Source={key:string;identity?:string;label:string;paths:readonly string[];read(path:string):Promise<string>};
export type Dict=Record<string,unknown>;
export type Content={role:string;path:string;media_type:string};
export type Obj={id:string;type:string;title:string;revision:number;status:string;summary?:string;tags:string[];aliases:string[];data:Dict;content:Content[];relations:{type:string;target:string}[];raw:Dict};
export type Brain={source:Source;id:string;title:string;objects:Map<string,Obj>;redirects:Map<string,string>;home:string[];tombstones:Set<string>};
export type View=Dict&{kind:string};
export function dict(v:unknown):Dict{if(!v||typeof v!=='object'||Array.isArray(v))throw Error('Expected object');return v as Dict;}
export function str(v:unknown):string{if(typeof v!=='string'||!v.length)throw Error('Expected text');return v;}
export function arr(v:unknown):unknown[]{if(!Array.isArray(v))throw Error('Expected array');return v;}
export function list(v:unknown):Dict[]{return arr(v).map(dict);}
const strings=(v:unknown)=>v===undefined?[]:arr(v).map(str);
export const isId=(v:unknown):v is string=>typeof v==='string'&&/^[a-z0-9][a-z0-9-]{0,63}$/.test(v)&&!v.endsWith('\n');
function ids(v:unknown):string[]{const a=arr(v);if(!a.every(isId)||new Set(a).size!==a.length)throw Error('Invalid IDs');return a;}
export function safePath(p:string):boolean{return p.length<=512&&p.split('/').every(s=>s&&s!=='.'&&s!=='..'&&!/[\\:\u0000-\u001f\u007f]/.test(s));}
export function parse(s:string):Dict{if(s.length>524288||scanJson(s))throw Error('Invalid or oversized JSON');const d=dict(JSON.parse(s));const todo:unknown[]=[d];let n=0;while(todo.length){const x=todo.pop();if(++n>100000)throw Error('JSON too complex');if(typeof x==='number'&&!Number.isFinite(x))throw Error('Invalid number');if(x&&typeof x==='object')for(const y of Object.values(x))todo.push(y);}return d;}
export function utf8(s:string):Uint8Array{const bytes:number[]=[];for(const c of s){let n=c.codePointAt(0)!;if(n>=0xd800&&n<=0xdfff)n=0xfffd;if(n<128)bytes.push(n);else if(n<2048)bytes.push(192|(n>>6),128|(n&63));else if(n<65536)bytes.push(224|(n>>12),128|((n>>6)&63),128|(n&63));else bytes.push(240|(n>>18),128|((n>>12)&63),128|((n>>6)&63),128|(n&63));}return new Uint8Array(bytes);}
export const canonical=(b:Brain,id:string)=>b.objects.get(b.redirects.get(id)??id);
export const active=(b:Brain)=>[...b.objects.values()].filter(o=>o.status==='active');
const types=new Set(['record','concept','claim','experience','decision','preference','project','work','dataset','asset','collection','page']);
export async function openBrain(source:Source):Promise<Brain|null>{
 if(!source.paths.includes('brain.json'))return null;
 const m=parse(await source.read('brain.json'));if(m.protocol!=='brain'||m.version!==VERSION||!isId(m.id))throw Error('Unsupported Brain manifest');
 if(m.required_features!==undefined&&arr(m.required_features).length)throw Error('Unsupported required feature');
 const members=ids(m.objects);if(members.length>32)throw Error('Candidate limit: 32 objects per repository');
 const b:Brain={source,id:m.id,title:str(m.title),objects:new Map(),redirects:new Map(),home:[],tombstones:new Set(m.tombstones===undefined?[]:ids(m.tombstones))};
 for(const id of members){
  if(b.tombstones.has(id))throw Error('Live/tombstone overlap');
  const raw=parse(await source.read('objects/'+id+'/object.json'));if(raw.id!==id||typeof raw.revision!=='number'||!Number.isSafeInteger(raw.revision)||raw.revision<1)throw Error('Invalid object identity');
  if(raw.type==='redirect'){if(!isId(raw.target))throw Error('Invalid redirect');b.redirects.set(id,raw.target);continue;}
  const type=str(raw.type),status=str(raw.status);if(!types.has(type)||!['active','archived','superseded'].includes(status))throw Error('Unsupported object');
  const content=raw.content===undefined?[]:list(raw.content).map(c=>{const path=str(c.path);if(!safePath(path))throw Error('Unsafe content path');return {path,role:str(c.role),media_type:str(c.media_type)};});
  if(new Set(content.map(c=>c.path)).size!==content.length)throw Error('Duplicate content path');
  const relations=raw.relations===undefined?[]:list(raw.relations).map(r=>{if(!isId(r.target))throw Error('Invalid relation');return {type:str(r.type),target:r.target};});
  b.objects.set(id,{id,type,title:str(raw.title),revision:raw.revision,status,summary:typeof raw.summary==='string'?raw.summary:undefined,tags:strings(raw.tags),aliases:strings(raw.aliases),data:raw.data===undefined?{}:dict(raw.data),content,relations,raw});
 }
 for(const to of b.redirects.values())if(!b.objects.has(to))throw Error('Redirect chain or missing target');
 b.home=[...new Set((m.home===undefined?active(b).filter(o=>['page','collection'].includes(o.type)).map(o=>o.id):ids(m.home)).map(id=>{const o=canonical(b,id);if(!o||!['page','collection'].includes(o.type))throw Error('Invalid home reference');return o.id;}))];
 return b;
}
export function search(b:Brain,q:string){const words=q.normalize('NFKC').toLowerCase().trim().split(/\s+/).filter(Boolean);return active(b).filter(o=>{const hay=[o.title,o.id,o.type,o.summary??'',...o.tags,...o.aliases].join(' ').normalize('NFKC').toLowerCase();return words.every(w=>hay.includes(w));});}
function cmp(a:string,b:string){const x=Array.from(a,s=>s.codePointAt(0)!),y=Array.from(b,s=>s.codePointAt(0)!);for(let i=0;i<Math.min(x.length,y.length);i++)if(x[i]!==y[i])return x[i]-y[i];return x.length-y.length;}
export function collection(b:Brain,o:Obj){const q=dict(o.data.query??{}),wanted=q.ids===undefined?null:new Set(ids(q.ids).map(id=>{const a=canonical(b,id);if(!a)throw Error('Missing collection reference');return a.id;}));const statuses=q.status===undefined?['active']:strings(q.status),types=q.type===undefined?null:strings(q.type),tags=strings(q.tags_all);
 const result=[...b.objects.values()].filter(a=>a.id!==o.id&&statuses.includes(a.status)&&(!wanted||wanted.has(a.id))&&(!types||types.includes(a.type))&&tags.every(t=>a.tags.includes(t)));
 if(q.sort!==undefined){const s=dict(q.sort),field=str(s.field),dir=s.direction==='desc'?-1:1;const value=(a:Obj)=>field==='title'?a.title:['created_at','updated_at'].includes(field)?a.raw[field]:dict(a.raw.temporal??{})[field];
 result.sort((a,c)=>{const x=value(a),y=value(c);if(typeof x!=='string'||typeof y!=='string')return typeof x==='string'?-1:typeof y==='string'?1:cmp(a.id,c.id);const v=field==='title'?cmp(x,y):Date.parse(x)-Date.parse(y);return (Number.isFinite(v)?v*dir:0)||cmp(a.id,c.id);});}return result;}
export const views=(o:Obj):View[]=>list(o.data.views).map(v=>({...v,kind:str(v.kind)}));
export async function content(b:Brain,o:Obj,c:Content){if(!o.content.includes(c)||!safePath(c.path))throw Error('Invalid content path');return b.source.read('objects/'+o.id+'/'+c.path);}
export function current(b:Brain,o:Obj){const seen=new Set<string>(),path=new Set<string>();function visit(a:Obj):boolean{if(path.has(a.id))return false;if(seen.has(a.id))return true;path.add(a.id);if(a.raw.derivation!==undefined)for(const s of list(dict(a.raw.derivation).sources)){if(!isId(s.object))return false;const n=b.objects.get(s.object);if(!n||n.revision!==s.revision||!visit(n))return false;}path.delete(a.id);seen.add(a.id);return true;}return visit(o);}
