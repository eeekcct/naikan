import {active,content,current,utf8,type Brain,type Obj,type Content} from './model';
export const SEARCH_FILES=20,SEARCH_BYTES=2*1024*1024;
const normalized=(s:string)=>s.normalize('NFKC').toLowerCase();
export async function bodySearch(b:Brain,query:string,signal:AbortSignal){
 const check=()=>{if(signal.aborted||b.invalid)throw Error('Search canceled');};
 check();if(b.source.private)throw Error('Body search is not enabled for private sources.');
 if(query.length>200)throw Error('Invalid search query');
 const words=normalized(query).trim().split(/\s+/).filter(Boolean);
 if(!words.length||query.length>200||words.length>20)throw Error('Invalid search query');
 // Remote sources search only acquired paths; offline copies only captured paths.
 const acquired=b.source.acquiredPaths?new Set(b.source.acquiredPaths()):b.source.key.startsWith('offline:')?new Set(b.source.paths):null;
 const eligible:{o:Obj;c:Content}[]=[];let total=0;
 for(const o of active(b)){check();for(const c of o.content){if(!['primary','attachment'].includes(c.role)||!['text/plain','text/markdown'].includes(c.media_type))continue;total++;if(eligible.length<SEARCH_FILES&&(!acquired||acquired.has('objects/'+o.id+'/'+c.path))&&current(b,o))eligible.push({o,c});}}
 let checked=0,unavailable=0,bytes=0,attempted=0;const matches=new Map<string,Obj>();
 for(const {o,c} of eligible.slice(0,SEARCH_FILES)){
  check();if(bytes>=SEARCH_BYTES)break;attempted++;
  let raw:string;try{raw=await content(b,o,c);}catch{check();unavailable++;continue;}
  check();const size=utf8(raw).length;if(size>SEARCH_BYTES-bytes){unavailable++;break;}bytes+=size;checked++;
  const text=normalized(raw);if(words.every(w=>text.includes(w)))matches.set(o.id,o);
 }
 check();return {items:[...matches.values()],checked,unavailable,total,attempted,partial:checked<total};
}
