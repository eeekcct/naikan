import {ENTITY,GRAPH,profile,record} from './graph-profiles';
import {canonical,current,isId,list,fullObject,type Brain,type Obj,type Dict} from './model';
import {compareInstants} from './instant';

export const TYPED='brain:relation-types-v1', EVIDENCE='brain:edge-evidence-v1', EXTERNAL='brain:external-links-v1';
export const LINKED=[TYPED,EVIDENCE,EXTERNAL];
export const roles=['brain:based-on','brain:lead','brain:character-of','brain:about','brain:uses','brain:lists'];
export type Proof={provenance:{sources:Dict[];review:string;assertion:string};confidence?:string;condition?:string;valid_from?:string;valid_until?:string};
export type Relation={type:string;target:string;qualified?:true;evidence?:Proof};
export type Pin={brain:string;target:string;revision:number;type:string;sha256:string;evidence?:Proof};

function check(ok:unknown):asserts ok{if(!ok)throw Error('Invalid linked relation');}
function fields(data:Dict,keys:string[]){check(Object.keys(data).every(k=>keys.includes(k)));}
function text(v:unknown):v is string{return typeof v==='string'&&!!v.trim();}
function instant(v:unknown):v is string{
  if(!text(v)||!/^\d{4}-\d\d-\d\dT(?:[01]\d|2[0-3]):[0-5]\d:[0-5]\d(?:\.\d+)?(?:Z|[+-](?:[01]\d|2[0-3]):[0-5]\d)$/i.test(v)||v.trim()!==v)return false;
  const d=new Date(v.slice(0,10));
  return Number.isFinite(d.getTime())&&d.toISOString().slice(0,10)===v.slice(0,10)&&compareInstants(v,v)===0;
}
function proof(value:unknown,features:string[]):asserts value is Proof {
  check(features.includes(EVIDENCE)&&record(value)&&record(value.provenance));
  fields(value,['provenance','confidence','valid_from','valid_until','condition']);
  const p=value.provenance;
  fields(p,['sources','assertion','review','agent']);
  check(text(p.assertion)&&['statement','observation','inference','hypothesis','opinion','mixed'].includes(p.assertion));
  check(text(p.review)&&['confirmed','unreviewed','disputed'].includes(p.review)&&(!('agent'in p)||text(p.agent)));
  const sources=list(p.sources);
  check(sources.length>0);
  for(const s of sources){
    fields(s,['object','revision','locator','selector']);
    check(!('selector'in s)||text(s.selector));
    if('object'in s)check(isId(s.object)&&!('locator'in s)&&(!('revision'in s)||positive(s.revision)));
    else check(text(s.locator)&&!('revision'in s));
  }
  if('confidence'in value)check(text(value.confidence)&&['low','medium','high'].includes(value.confidence));
  if('condition'in value)check(text(value.condition));
  if('valid_from'in value)check(instant(value.valid_from));
  if('valid_until'in value)check(instant(value.valid_until));
  if(instant(value.valid_from)&&instant(value.valid_until))check(compareInstants(value.valid_from,value.valid_until)<0);
}
function positive(v:unknown){return typeof v==='number'&&Number.isSafeInteger(v)&&v>0;}
export function relation(r:Dict,features:string[],indexed:boolean):Relation{
  fields(r,indexed?['type','target','qualified']:['type','target','evidence']);
  check(isId(r.target)&&text(r.type));
  const edge={target:r.target,type:r.type};
  if('qualified'in r){
    check(indexed&&features.includes(EVIDENCE)&&r.qualified===true&&!('evidence'in r));
    return {...edge,qualified:true};
  }
  if('evidence'in r){
    check(!indexed);
    proof(r.evidence,features);
    return {...edge,evidence:r.evidence};
  }
  return edge;
}
export function confirmedInstrument(edge:Relation,at:string){
  const p=edge.evidence;
  if(!p)return !edge.qualified;
  if(p.condition||p.provenance.review!=='confirmed'||!['statement','observation'].includes(p.provenance.assertion))return false;
  if(!p.valid_from&&!p.valid_until)return true;
  return instant(at)&&(!p.valid_from||compareInstants(at,p.valid_from)>=0)&&(!p.valid_until||compareInstants(at,p.valid_until)<0);
}
export function checkRole(source:Obj,role:string,target?:Obj){
  const from=profile(source.raw,ENTITY)?.kind;
  const to=target&&profile(target.raw,ENTITY)?.kind;
  const title=!target||target.type==='work'||to==='book'||to==='media-title';
  switch(role){
    case 'brain:based-on':check(source.type==='work'&&title);break;
    case 'brain:lead':check(source.type==='work'&&(!target||to==='character'||to==='person'));break;
    case 'brain:character-of':check(from==='character'&&title);break;
    case 'brain:about':check(['work','concept','record','claim','experience','project'].includes(source.type));break;
    case 'brain:uses':check(source.type==='project'&&(!target||['technology','service','tool'].includes(String(to))||['project','asset'].includes(target.type)));break;
    case 'brain:lists':check((from==='organization'||source.type==='collection')&&title);break;
    default:check(role==='references'||role==='related_to');
  }
}

export function pins(o:Obj):Pin[]{
  return (profile(o.raw,'brain:external-links')?.links??[]) as Pin[];
}
function sources(b:Brain,e?:Proof){
  for(const s of e?.provenance.sources??[])if(isId(s.object)){
    const target=canonical(b,s.object);
    const rev=b.redirects.has(s.object)?b.redirectRevisions?.get(s.object):target?.revision;
    check(target&&(s.revision===undefined||(rev!==undefined&&Number(s.revision)<=rev)));
  }
}
export function validateLinked(b:Brain,o:Obj){
  const typed=b.features.includes(TYPED);
  const seen=new Map<string,boolean>();
  for(const edge of o.relations){
    const target=canonical(b,edge.target);
    if(typed&&roles.includes(edge.type)){
      check(target&&target.id!==o.id);
      checkRole(o,edge.type,target);
    }
    if(!b.features.includes(EVIDENCE))continue;
    const qualified=!!(edge.evidence||edge.qualified);
    const key=edge.type+'|'+(target?.id??edge.target);
    check(!seen.has(key)||(!qualified&&!seen.get(key)));
    if(qualified)check(target);
    seen.set(key,qualified);
    sources(b,edge.evidence);
  }
  if(!record(o.raw.profiles)||!Object.hasOwn(o.raw.profiles,'brain:external-links'))return;
  const envelope=o.raw.profiles['brain:external-links'];
  check(record(envelope));fields(envelope,['version','data']);
  const data=profile(o.raw,'brain:external-links');
  check(b.features.includes(EXTERNAL)&&data&&Array.isArray(data.links)&&data.links.length&&data.links.length<=256);
  fields(data,['links']);
  const unique=new Set<string>();
  for(const p of list(data.links)){
    fields(p,['brain','type','target','revision','sha256','evidence']);
    check(isId(p.brain)&&p.brain!==b.id&&isId(p.target)&&positive(p.revision)&&text(p.type));
    check(text(p.sha256)&&p.sha256.length===64&&/^[a-f0-9]{64}$/.test(p.sha256));
    if(roles.includes(p.type))check(typed);
    checkRole(o,p.type);
    const key=[p.brain,p.target,p.type].join('|');
    check(!unique.has(key));unique.add(key);
    if('evidence'in p){proof(p.evidence,b.features);sources(b,p.evidence);}
  }
}

// The canonical source owns the evidence, even when a row is reached in reverse.
export async function edgeProofs(b:Brain,source:Obj,target:string){
  const full=await fullObject(b,source);
  check(!b.invalid&&current(b,full));
  return full.relations.filter(e=>e.evidence&&canonical(b,e.target)?.id===target);
}
export function checkFeatures(features:string[]){
  if(features.some(f=>LINKED.includes(f)))check(features.includes(GRAPH));
}
