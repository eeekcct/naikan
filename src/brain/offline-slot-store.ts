import type {SnapshotStore} from './offline-snapshot';
import {checkRepositoryIdentity} from './source-registry';
export const MAX_RECORD_BYTES=2*4*1024*1024+256*1024;
type Slot=0|1;
type Pointer={identity:string;slot:Slot};
export type SlotIO={readPointer():Promise<string|null>;writePointer(value:string):Promise<void>;clearPointer():Promise<void>;readSlot(slot:Slot):Promise<string|null>;writeSlot(slot:Slot,value:string):Promise<void>;deleteSlot(slot:Slot):Promise<void>};
function pointer(raw:string|null):Pointer|null{
 if(raw===null)return null;
 if(raw.length>128)throw Error('Invalid offline pointer');
 const v=JSON.parse(raw);if(!v||typeof v!=='object'||(v.slot!==0&&v.slot!==1))throw Error('Invalid offline pointer');
 return {identity:checkRepositoryIdentity(undefined,v.identity),slot:v.slot};
}
// One device-wide public snapshot, two fixed files. All operations serialize.
export function slotStore(io:SlotIO):SnapshotStore&{clear():Promise<void>}{
 let queue:Promise<unknown>=Promise.resolve();
 function serial<T>(run:()=>Promise<T>):Promise<T>{const next=queue.catch(()=>{}).then(run);queue=next;return next;}
 async function clear(){await io.clearPointer();let failed=false;for(const slot of [0,1] as const){try{await io.deleteSlot(slot);}catch{failed=true;}}if(failed)throw Error('Could not delete offline files');}
 return {
  read:key=>serial(async()=>{checkRepositoryIdentity(undefined,key);const p=pointer(await io.readPointer());if(!p||p.identity!==key)return null;const raw=await io.readSlot(p.slot);if(raw===null||raw.length>MAX_RECORD_BYTES)throw Error('Offline copy unavailable');return raw;}),
  replace:(key,record)=>serial(async()=>{checkRepositoryIdentity(undefined,key);if(!record.length||record.length>MAX_RECORD_BYTES)throw Error('Offline record size limit');const prior=pointer(await io.readPointer()),slot:Slot=prior?.slot===0?1:0;await io.writeSlot(slot,record);if(await io.readSlot(slot)!==record)throw Error('Offline write verification failed');await io.writePointer(JSON.stringify({identity:key,slot}));if(prior)try{await io.deleteSlot(prior.slot);}catch{/* inactive file is bounded; clear retries both slots */}}),
  remove:key=>serial(async()=>{checkRepositoryIdentity(undefined,key);const p=pointer(await io.readPointer());if(p?.identity===key)await clear();}),
  clear:()=>serial(clear)
 };
}
