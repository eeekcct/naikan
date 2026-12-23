import {CONTEXT,EVENT,GRAPH,PROPERTIES,profile,record} from './graph-profiles';
import {TYPED} from './linked-relations';
import type {Obj} from './model';

export const PUBLISHING='brain:publishing-v1', PRODUCTS='brain:products-v1';
export const TRANSACTIONS='brain:transactions-v1', CREATIVE='brain:creative-works-v1', RUNNING='brain:running-v1';
export const DOMAINS=[PUBLISHING,PRODUCTS,TRANSACTIONS,CREATIVE,RUNNING];
const retired=['brain:book','brain:architecture','brain:model-3d','brain:comparison','brain:learning-path'];
const creativeRoles=['brain:based-on','brain:lead','brain:character-of','brain:lists'];

// Both drafts identify as 0.1.0-draft. Only a domain declaration distinguishes them.
function legacy(features:string[]){
  return !features.some(f=>DOMAINS.includes(f));
}
export function runningEnabled(features:string[]){
  return features.includes(RUNNING)||legacy(features);
}

function requireFeature(features:string[],name:string){
  if(!features.includes(name))throw Error('Missing required feature: '+name);
}
export function checkDomains(features:string[]){
  if(features.some(f=>f!==PUBLISHING&&DOMAINS.includes(f)))requireFeature(features,GRAPH);
  if(features.includes(CREATIVE))requireFeature(features,TYPED);
}

export function distanceMeters(value:unknown){
  if(!record(value)||value.unit!=='m'||typeof value.number!=='string'||Object.keys(value).length!==2||
     !/^(?:(?:0|[1-9][0-9]*)(?:\.[0-9]+)?|-0(?:\.0+)?)$/.test(value.number))throw Error('Invalid event distance');
  return value.number;
}

// Run on both projected metadata and canonical records. Pins and most profiles
// are deliberately absent from the portable index.
export function checkObjectDomains(obj:Obj,features:string[]){
  const {raw,relations}=obj;
  const kind=profile(raw,EVENT)?.kind;
  const values=profile(raw,PROPERTIES)?.values;
  if(record(values)&&Object.hasOwn(values,'brain:distance')){
    if(!kind)throw Error('Distance requires an event');
    distanceMeters(values['brain:distance']);
  }
  if(legacy(features))return;
  const profiles=raw.profiles;
  if(record(profiles)&&retired.some(key=>Object.hasOwn(profiles,key)&&!(key==='brain:model-3d'&&record(profiles[key])&&profiles[key].version===2)))throw Error('Retired Brain profile');
  if(obj.type==='work')requireFeature(features,PUBLISHING);
  if(!features.includes(GRAPH))return;

  const context=features.includes(CONTEXT);
  const has=(...roles:string[])=>relations.some(r=>roles.includes(r.type));
  if(kind==='run')requireFeature(features,RUNNING);
  if(kind==='failure'||has('brain:instance-of','brain:manufacturer')||
    (context&&has('brain:component','brain:configuration-of')))requireFeature(features,PRODUCTS);
  if(kind==='purchase'||kind==='sale'||kind==='transfer'||has('brain:from','brain:to')||
    (context&&has('brain:seller')))requireFeature(features,TRANSACTIONS);
  if(features.includes(TYPED)){
    const links=profile(raw,'brain:external-links')?.links;
    if(has(...creativeRoles)||(Array.isArray(links)&&links.some(link=>
      record(link)&&typeof link.type==='string'&&creativeRoles.includes(link.type))))requireFeature(features,CREATIVE);
  }
}
