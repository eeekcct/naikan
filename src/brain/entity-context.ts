import {CONTEXT,ENTITY,EVENT,PROPERTIES,profile} from './graph-profiles';
import {canonical,current,type Brain,type Obj} from './model';

export {CONTEXT};
export const contextRoles=['brain:configuration-of','brain:component','brain:seller','brain:provider','brain:implemented-in','brain:located-in'];
const parties=['person','organization'];
const transactions=['purchase','sale','transfer'];
export const coreSubject=(o:Obj)=>['project','work','asset'].includes(o.type);
const kind=(o:Obj)=>String(profile(o.raw,ENTITY)?.kind??'');

export function contextSection(o:Obj){
  if(profile(o.raw,EVENT))return 'event';
  if(kind(o)==='item')return 'individual';
  if(kind(o)||coreSubject(o))return 'subject';
  return o.relations.some(e=>e.type==='brain:configuration-of')?'configuration':'other';
}

function requireContext(ok:unknown):asserts ok{if(!ok)throw Error('Invalid entity context');}

export function validateContext(b:Brain,o:Obj){
  if(!b.features.includes(CONTEXT))return;
  const event=String(profile(o.raw,EVENT)?.kind??''),source=kind(o);
  requireContext(!(source&&event));
  if(profile(o.raw,PROPERTIES))requireContext(source||event||coreSubject(o));
  let host='',sellers=0;
  const components=new Set<string>(),seen=new Set<string>();
  for(const edge of o.relations){
    const role=edge.type;
    if(!contextRoles.includes(role)&&role!=='brain:item'&&role!=='brain:actor')continue;
    const target=canonical(b,edge.target);
    requireContext(target&&target.id!==o.id);
    const dest=kind(target),key=role+'|'+target.id;
    if(role==='brain:actor'){
      requireContext(event&&parties.includes(dest));
      continue;
    }
    requireContext(!seen.has(key));seen.add(key);
    if(edge.quantity!==undefined){
      requireContext(role==='brain:component'||(role==='brain:item'&&transactions.includes(event)));
      requireContext(dest!=='item'||edge.quantity===1);
    }
    switch(role){
      case 'brain:item':requireContext(event&&(dest||target.type==='concept'||coreSubject(target)));break;
      case 'brain:configuration-of':
      case 'brain:component':
        requireContext(o.type==='record'&&!event&&!source&&(dest||coreSubject(target)));
        if(role==='brain:component')components.add(target.id);
        else {requireContext(!host);host=target.id;}
        break;
      case 'brain:seller':
        requireContext(['purchase','sale'].includes(event)&&parties.includes(dest)&&++sellers===1);break;
      case 'brain:located-in':requireContext(['organization','place'].includes(source)&&dest==='place');break;
      default:
        requireContext(o.type==='project'||['service','tool','software'].includes(source));
        requireContext((role==='brain:provider'?parties:['technology','language']).includes(dest));
    }
  }
  if(host||components.size)requireContext(host&&components.size&&!components.has(host));
}

// Use only explicit, available actors. No built-in "self" ID or inferred owner.
export function eventActors(b:Brain,o:Obj){
  const result=new Map<string,{title:string;qualified:boolean}>();
  if(!b.features.includes(CONTEXT)||!profile(o.raw,EVENT))return result;
  for(const edge of o.relations){
    if(edge.type!=='brain:actor')continue;
    const person=canonical(b,edge.target);
    if(person?.status==='active'&&current(b,person)&&parties.includes(kind(person)))
      result.set(person.id,{title:person.title,qualified:!!(edge.qualified||edge.evidence)});
  }
  return result;
}

export function needsProvenance(o:Obj){
  return contextSection(o)==='configuration'||!!profile(o.raw,EVENT);
}
