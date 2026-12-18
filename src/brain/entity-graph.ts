import {distanceMeters,runningEnabled} from './domains';
import {CONTEXT,contextSection,coreSubject} from './entity-context';
import {confirmedInstrument,TYPED,propertyProofs} from './linked-relations';
import {evidence} from './usage-records';
import {canonical,cmp,current,type Brain,type Obj} from './model';
import {ENTITY,EVENT,GRAPH,MENTIONS,MAX_MENTIONS,PROPERTIES,profile,record} from './graph-profiles';
import {compareInstants,localDay} from './instant';
import {sha256} from './hash';
import type {Mention} from '../core/reader-content';

export type Neighbor={item:Obj;direction:'in'|'out';roles:string[];section?:ReturnType<typeof contextSection>;quantities?:Record<string,number>;oppositeQuantities?:Record<string,number>;typed?:boolean;qualified?:boolean;oppositeQualified?:boolean;opposite?:string[]};
type Labels=Set<string>&{quantities?:Record<string,number>;qualified?:boolean};
type Edges=Map<string,Map<string,Labels>>;
const incoming=new WeakMap<Brain,Edges>();

// A new snapshot has its own map, even when the individual revision is unchanged.
function reverse(b:Brain){
  let map=incoming.get(b);
  if(map)return map;
  map=new Map();
  for(const obj of b.objects.values()){
    if(obj.status!=='active')continue;
    for(const r of obj.relations){
      const target=canonical(b,r.target);
      if(!target)continue;
      let sources=map.get(target.id);
      if(!sources){sources=new Map();map.set(target.id,sources);}
      let roles=sources.get(obj.id);
      if(!roles){roles=new Set();sources.set(obj.id,roles);}
      roles.add(r.type);
      if(r.quantity!==undefined)(roles.quantities??={})[r.type]=r.quantity;
      if(r.qualified||r.evidence)roles.qualified=true;
    }
  }
  incoming.set(b,map);
  return map;
}

export function backlinks(b:Brain,id:string){
  return [...(reverse(b).get(id)??[])].flatMap(([key,roles])=>{
    const obj=b.objects.get(key);
    return obj&&key!==id&&[...roles].some(role=>role!=='part_of')&&current(b,obj)?[obj]:[];
  });
}

export function occurrence(o:Obj){
  const event=profile(o.raw,EVENT);
  const at=typeof event?.at==='string'?event.at:'';
  const on=at?localDay(at):String(event?.on??'');
  return {kind:String(event?.kind??''),on,at};
}
export function entityKind(o:Obj){return String(profile(o.raw,ENTITY)?.kind??'');}

export function neighborhood(b:Brain,o:Obj):Neighbor[]{
  if(!b.features.includes(GRAPH)||b.invalid||!current(b,o))return [];
  const out=new Map<string,Labels>();
  for(const edge of o.relations){
    const obj=canonical(b,edge.target);
    if(!obj)continue;
    let labels=out.get(obj.id);
    if(!labels){labels=new Set();out.set(obj.id,labels);}
    labels.add(edge.type);
    if(edge.quantity!==undefined)(labels.quantities??={})[edge.type]=edge.quantity;
    if(edge.qualified||edge.evidence)labels.qualified=true;
  }
  const rows:Neighbor[]=[];
  for(const direction of ['in','out'] as const){
    const group=direction==='in'?reverse(b).get(o.id):out;
    group?.forEach((labels,key)=>{
      const item=b.objects.get(key);
      if(item&&item.status==='active'&&current(b,item))
        rows.push({item,direction,
          ...(b.features.includes(CONTEXT)?{section:contextSection(item)}:{}),
          ...(labels.quantities?{quantities:{...labels.quantities}}:{}),...(b.features.includes(TYPED)?{typed:true}:{}),...(labels.qualified?{qualified:true}:{}),roles:[...labels].sort(cmp)});
    });
  }
  const dated=rows.map(row=>({row,...occurrence(row.item)}));
  dated.sort((x,y)=>cmp(y.on,x.on)||(x.at&&y.at?compareInstants(y.at,x.at):Number(!!y.at)-Number(!!x.at))
    ||cmp(x.row.item.id,y.row.item.id)||cmp(x.row.direction,y.row.direction));
  return dated.map(x=>x.row);
}

// Projects and works are already stable graph targets. They do not need a
// duplicate concept just to appear next to an entity in the reader.
export function connections(b:Brain,o:Obj){
  const history:Neighbor[]=[],links:Neighbor[]=[];
  const subject=entityKind(o)||occurrence(o).kind||o.type==='work'||o.type==='project'||(b.features.includes(CONTEXT)&&(coreSubject(o)||contextSection(o)==='configuration'));
  for(const entry of neighborhood(b,o)){
    const other=entry.item;
    if(entry.direction==='in'&&occurrence(other).kind)history.push(entry);
    else if(subject||entityKind(other)||occurrence(other).kind||other.type==='work'||other.type==='project'||
      entry.roles.some(role=>role.startsWith('brain:')))links.push(entry);
  }
  return {history,links};
}

export function attributes(o:Obj){
  const values=profile(o.raw,PROPERTIES)?.values;
  const fields:{key:string;value:string}[]=[];
  if(record(values))for(const [key,v] of Object.entries(values)){
    if(!record(v))continue;
    const value=typeof v.text==='string'?v.text:typeof v.boolean==='boolean'?String(v.boolean):
      typeof v.amount==='string'&&typeof v.currency==='string'?v.amount+' '+v.currency:
      typeof v.number==='string'&&typeof v.unit==='string'?v.number+(v.unit==='1'?'':' '+v.unit):undefined;
    if(value)fields.push({key,value});
  }
  return fields;
}

export function usageRecords(rows:Neighbor[]){
  return rows.filter(r=>r.direction==='in'&&r.roles.includes('brain:instrument')
    &&['run','use'].includes(occurrence(r.item).kind)).map(r=>r.item);
}

// Use exact decimal digits; absent measurements are never interpreted as zero.
export async function usage(b:Brain,records:Obj[],live:()=>boolean,progress?:(count:number)=>void,measure?:(obj:Obj,meters:string)=>void,instrument?:string){
  if(!runningEnabled(b.features))throw Error('Running usage is not enabled');
  let uses=0,runs=0,measured=0,scale=0,total=BigInt(0);
  let count=0;
  for await(const obj of evidence(b,records,live)){
    if(++count%128===0&&count<records.length){
      progress?.(count);
      await new Promise<void>(resolve=>setTimeout(resolve,0));
    }
    if(!live()||b.invalid)throw Error('Unavailable snapshot');
    const proof=obj.raw.provenance;
    if(!record(proof)||proof.review!=='confirmed'||!['statement','observation'].includes(String(proof.assertion)))continue;
    if(instrument){
      const edge=obj.relations.find(r=>r.type==='brain:instrument'&&canonical(b,r.target)?.id===instrument);
      if(!edge||!confirmedInstrument(edge,occurrence(obj).at))continue;
    }
    const {kind}=occurrence(obj);
    if(kind!=='run'&&kind!=='use')continue;
    uses++;
    if(kind!=='run')continue;
    runs++;
    const values=profile(obj.raw,PROPERTIES)?.values;
    if(!record(values)||!Object.hasOwn(values,'brain:distance'))continue;
    const proofForDistance=propertyProofs(obj)['brain:distance'];
    if(proofForDistance&&(proofForDistance.condition||proofForDistance.provenance.review!=='confirmed'||
      !['statement','observation'].includes(proofForDistance.provenance.assertion)))continue;
    const distance=distanceMeters(values['brain:distance']);
    if(distance.length>128)throw Error('Distance exceeds calculation budget');
    const [whole,frac='']=distance.split('.');
    const places=Math.max(scale,frac.length);
    total=total*BigInt(10)**BigInt(places-scale)+BigInt(whole+frac.padEnd(places,'0'));
    measure?.(obj,distance);
    measured++;scale=places;
  }
  if(!live()||b.invalid||count!==records.length)throw Error('Incomplete usage');
  const digits=total.toString().padStart(scale+1,'0');
  return {uses,runs,measured,meters:!measured?null:scale?digits.slice(0,-scale)+'.'+digits.slice(-scale):digits};
}

export function mentions(b:Brain,o:Obj,path:string,bytes:Uint8Array,text:string):Mention[]{
  const anchors=profile(o.raw,MENTIONS)?.anchors;
  if(b.invalid||!b.features.includes(GRAPH)||!Array.isArray(anchors)||anchors.length>MAX_MENTIONS||
    !o.content.some(f=>f.path===path&&f.role==='primary'&&['text/plain','text/markdown'].includes(f.media_type)))return [];
  const targets=new Set(o.relations.map(r=>canonical(b,r.target)?.id));
  const digest=sha256(bytes),spans:Mention[]=[];
  for(const a of anchors){
    if(!record(a)||a.path!==path||a.sha256!==digest||typeof a.quote!=='string'||!a.quote||typeof a.target!=='string')continue;
    const object=canonical(b,a.target);
    if(!object||!targets.has(object.id)||object.status!=='active'||!current(b,object))continue;
    const prefix=a.prefix??'',suffix=a.suffix??'';
    if(typeof prefix!=='string'||typeof suffix!=='string')continue;
    const needle=prefix+a.quote+suffix;
    const index=text.indexOf(needle);
    if(index<0||text.indexOf(needle,index+1)>=0)continue;
    const start=index+prefix.length;
    spans.push({start,end:start+a.quote.length,target:object.id});
  }
  spans.sort((a,b)=>a.start-b.start);
  let end=0;
  return spans.filter((span,i)=>{
    const keep=span.start>=end&&(!spans[i+1]||span.end<=spans[i+1].start);
    end=Math.max(span.end,end);
    return keep;
  });
}
