import {checkRole,roles,type Pin} from './linked-relations';
import {current,openBrain,verifiedObject,type Source,type Obj} from './model';
import {GRAPH} from './graph-profiles';
import {objectPath} from './storage';
import {decode,exactBytes} from './index-cache';
import {sha256} from './hash';

export type Grant={snapshot:string;source:Source};
export type Resolution={status:'resolved';title:string;type:string}|{status:'unavailable';coverage:'partial'};
const unavailable={status:'unavailable',coverage:'partial'} as const;

// The caller grants metadata access to one explicitly selected publication.
// No repository, path, credential or secondary grant comes from the link.
export async function resolvePin(owner:Obj,pin:Pin,grant?:Grant):Promise<Resolution>{
  if(!grant||grant.snapshot!==grant.source.key)return unavailable;
  try{
    const source=grant.source;
    // A flat publication must also expose exactly the bytes that were hashed.
    let digest:string|undefined;
    const readBytes=async(path:string)=>{
      const bytes=await exactBytes(source,path);
      if(path.endsWith('/'+pin.target+'/object.json'))digest=sha256(bytes);
      return bytes;
    };
    const brain=await openBrain({...source,sessionOnly:true,reuseIndex:false,readBytes,
      read:async path=>decode(await readBytes(path))},pin.brain);
    if(!brain||brain.id!==pin.brain||brain.invalid)return unavailable;
    const row=brain.objects.get(pin.target); // Do not resolve redirects.
    if(!row||row.status!=='active'||row.revision!==pin.revision||!current(brain,row))return unavailable;
    const target=brain.index?verifiedObject(brain,row,await readBytes(objectPath(brain,pin.target,'object.json'))):row;
    if(digest!==pin.sha256)return unavailable;
    if(roles.includes(pin.type)&&!brain.features.includes(GRAPH))return unavailable;
    checkRole(owner,pin.type,target);
    return {status:'resolved',title:target.title,type:target.type};
  }catch{return unavailable;}
}
