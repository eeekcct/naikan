import type {Dict} from './model';

export const MAX_MENTIONS=1024;
export const GRAPH = 'brain:entity-graph-v1';
export const CONTEXT='brain:entity-context-v1';
export const ENTITY = 'brain:entity', EVENT = 'brain:event';
export const PROPERTIES = 'brain:properties', MENTIONS = 'brain:mentions';

export function record(value:unknown):value is Dict {
  return !!value && typeof value==='object' && !Array.isArray(value);
}
export function profile(raw:Dict, name:string):Dict|undefined {
  if(!record(raw.profiles))return;
  const envelope=raw.profiles[name];
  if(record(envelope)&&envelope.version===1&&record(envelope.data))return envelope.data;
}

export function checkGraphProfiles(raw:Dict, enabled:boolean){
  if(!record(raw.profiles))return;
  for(const name of [ENTITY,EVENT,PROPERTIES,MENTIONS]){
    if(!Object.hasOwn(raw.profiles,name))continue;
    if(!enabled && name===ENTITY)continue; // Legacy descriptive entity.
    const data=profile(raw,name);
    if(!enabled||!data)throw Error('Unsupported graph profile');
    if(name===ENTITY||name===EVENT){
      if(typeof data.kind!=='string'||!data.kind||
        (name===ENTITY?!['concept','record'].includes(String(raw.type)):raw.type!=='record'))
        throw Error('Invalid graph subject');
      const keys=name===ENTITY?['kind']:['kind','on','at'];
      if(Object.keys(data).some(k=>!keys.includes(k)))throw Error('Unexpected graph field');
      if(data.on!==undefined && (data.at!==undefined||typeof data.on!=='string'||
         !/^\d{4}-\d\d-\d\d$/.test(data.on)||!Number.isFinite(Date.parse(data.on))||
         new Date(data.on).toISOString().slice(0,10)!==data.on))throw Error('Invalid event date');
      if(data.at!==undefined && (typeof data.at!=='string'||!/(?:z|[+-]\d\d:\d\d)$/i.test(data.at)||
         !Number.isFinite(Date.parse(data.at))))throw Error('Invalid event time');
    }
  }
}
