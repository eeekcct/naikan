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
export function privatePosition(brain:Brain,work:Obj,mark=false):Position|null{
 const p=store(brain)?.get(mark?'mark:'+work.id:work.id);return p?decodePosition(JSON.stringify(p)):null;
}
export function savePrivatePosition(brain:Brain,work:Obj,position:Position,mark=false):boolean{
 const entries=store(brain);if(!entries||brain.objects.get(work.id)?.revision!==work.revision)return false;
 let p:Position|null;try{p=decodePosition(JSON.stringify(position));if(!p||resolvePosition(brain,work,p).kind!=='ready')return false;}catch{return false;}
 const id=mark?'mark:'+work.id:work.id;entries.delete(id);entries.set(id,p);
 while(entries.size>LIMIT)entries.delete(entries.keys().next().value!);
 return true;
}
export function clearPrivatePosition(brain:Brain,work:Obj,mark=false){store(brain)?.delete(mark?'mark:'+work.id:work.id);}


// Only unchanged indexed documents are eligible. A new edition with reused IDs
// must never inherit a position from a different text.
export function transferPositions(from:Brain,to:Brain){
 const old=store(from),next=store(to);
 if(!old||!next||!from.source.identity||from.source.identity!==to.source.identity||from.id!==to.id)return;
 const same=(id:string)=>{
   const hash=from.index?.get(id)?.sha256;
   return !!hash&&hash===to.index?.get(id)?.sha256;
 };
 for(const [key,p] of old){
   const work=key.replace(/^mark:/,'');
   if(same(work)&&same(p.object))next.set(key,p);
 }
}
