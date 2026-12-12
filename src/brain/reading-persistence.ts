import {readPosition,writePosition,removePosition} from './reading-storage';
// Serialize per-work storage operations across screen remounts. Failed operations
// never poison the next request, and idle queues are released.
const pending=new Map<string,Promise<unknown>>();
export function serializePosition<T>(key:string,run:()=>Promise<T>):Promise<T>{
 const next=(pending.get(key)??Promise.resolve()).catch(()=>{}).then(run);
 pending.set(key,next);
 const release=()=>{if(pending.get(key)===next)pending.delete(key);};
 void next.then(release,release);
 return next;
}
export const loadReading=(key:string)=>serializePosition(key,()=>readPosition(key));
export const saveReading=(key:string,value:string)=>serializePosition(key,()=>writePosition(key,value));
export const clearReading=(key:string)=>serializePosition(key,()=>removePosition(key));
