import {decodePosition,resolvePosition,type Position} from './reading-position';
import type {Brain,Obj} from './model';
const LIMIT=128;
type Store={signal:AbortSignal;entries:Map<string,Position>};
const sessions=new WeakMap<Brain,Store>();
// One map per live Brain instance. It is never serialized or written to disk.
export function bindPrivateReading(brain:Brain,signal:AbortSignal){
 if(!brain.source.sessionOnly||signal.aborted||sessions.has(brain))return;
 const entries=new Map<string,Position>(),store={signal,entries};sessions.set(brain,store);
 signal.addEventListener('abort',()=>{entries.clear();sessions.delete(brain);},{once:true});
}
function store(brain:Brain){const s=sessions.get(brain);return brain.source.sessionOnly&&!brain.invalid&&s&&!s.signal.aborted?s.entries:undefined;}
export function privatePosition(brain:Brain,work:Obj):Position|null{
 const p=store(brain)?.get(work.id);return p?decodePosition(JSON.stringify(p)):null;
}
export function savePrivatePosition(brain:Brain,work:Obj,position:Position):boolean{
 const entries=store(brain);if(!entries||brain.objects.get(work.id)?.revision!==work.revision)return false;
 let p:Position|null;try{p=decodePosition(JSON.stringify(position));if(!p||resolvePosition(brain,work,p).kind!=='ready')return false;}catch{return false;}
 entries.delete(work.id);entries.set(work.id,p);
 while(entries.size>LIMIT)entries.delete(entries.keys().next().value!);
 return true;
}
export function clearPrivatePosition(brain:Brain,work:Obj){store(brain)?.delete(work.id);}
