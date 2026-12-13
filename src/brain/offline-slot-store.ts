import type {SnapshotStore} from './offline-snapshot';
import {checkRepositoryIdentity} from './source-registry';
export const MAX_RECORD_BYTES=2*4*1024*1024+256*1024;
export const MAX_OFFLINE_COPIES=4;
const SLOTS=[0,1,2,3,4] as const;
export type Slot=typeof SLOTS[number];
type Pointer={identity:string;slot:Slot};
export type OfflineUsage={identity:string;bytes:number|null};
export type SlotIO={readPointer():Promise<string|null>;writePointer(value:string):Promise<void>;clearPointer():Promise<void>;readSlot(slot:Slot):Promise<string|null>;sizeSlot?(slot:Slot):Promise<number|null>;writeSlot(slot:Slot,value:string):Promise<void>;deleteSlot(slot:Slot):Promise<void>};
function pointers(raw:string|null):Pointer[]{
 if(raw===null)return [];
 if(raw.length>1024)throw Error('Invalid offline pointer');
 const parsed=JSON.parse(raw),values=Array.isArray(parsed)?parsed:[parsed]; // migrate single-copy pointer
 if(values.length>MAX_OFFLINE_COPIES)throw Error('Invalid offline pointer');
 const result:Pointer[]=values.map(v=>{if(!v||typeof v!=='object'||!SLOTS.includes(v.slot))throw Error('Invalid offline pointer');return {identity:checkRepositoryIdentity(undefined,v.identity),slot:v.slot};});
 if(new Set(result.map(x=>x.identity)).size!==result.length||new Set(result.map(x=>x.slot)).size!==result.length)throw Error('Invalid offline pointer');
 return result;
}
// Four published copies and one staging slot; all operations serialize.
export function slotStore(io:SlotIO):SnapshotStore&{clear():Promise<void>;usage():Promise<OfflineUsage[]>}{
 let queue:Promise<unknown>=Promise.resolve();
 function serial<T>(run:()=>Promise<T>):Promise<T>{const next=queue.catch(()=>{}).then(run);queue=next;return next;}
 async function collect(entries:Pointer[]){let failed=false;for(const slot of SLOTS){if(entries.some(p=>p.slot===slot))continue;try{await io.deleteSlot(slot);}catch{failed=true;}}if(failed)throw Error('Could not delete offline files');}
 async function clear(){await io.clearPointer();await collect([]);}
 return {
  usage:()=>serial(async()=>{const entries=pointers(await io.readPointer());return Promise.all(entries.map(async p=>({identity:p.identity,bytes:io.sizeSlot?await io.sizeSlot(p.slot):null})));}),
  read:key=>serial(async()=>{checkRepositoryIdentity(undefined,key);const p=pointers(await io.readPointer()).find(x=>x.identity===key);if(!p)return null;const raw=await io.readSlot(p.slot);if(raw===null||raw.length>MAX_RECORD_BYTES)throw Error('Offline copy unavailable');return raw;}),
  replace:(key,record)=>serial(async()=>{checkRepositoryIdentity(undefined,key);if(!record.length||record.length>MAX_RECORD_BYTES)throw Error('Offline record size limit');const prior=pointers(await io.readPointer()),remaining=prior.filter(p=>p.identity!==key);if(remaining.length>=MAX_OFFLINE_COPIES)throw Error('Offline copy limit reached');const slot=SLOTS.find(s=>!prior.some(p=>p.slot===s));if(slot===undefined)throw Error('No offline staging slot');await io.writeSlot(slot,record);if(await io.readSlot(slot)!==record)throw Error('Offline write verification failed');const next=[...remaining,{identity:key,slot}];await io.writePointer(JSON.stringify(next));try{await collect(next);}catch{/* bounded orphan slots are retried by remove/clear */}}),
  remove:key=>serial(async()=>{checkRepositoryIdentity(undefined,key);const next=pointers(await io.readPointer()).filter(p=>p.identity!==key);await io.writePointer(JSON.stringify(next));await collect(next);}),
  clear:()=>serial(clear)
 };
}
