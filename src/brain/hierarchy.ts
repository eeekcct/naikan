import {canonical,cmp,type Brain,type Obj} from './model';
export type TreeRow={object:Obj;depth:number;kind:'node'|'link'|'cycle';parent?:string};
export function hierarchy(b:Brain,items:Obj[],cap=2000,maxDepth=24){
 const selected=new Map(items.map(o=>[o.id,o])),children=new Map<string,Set<string>>(),parents=new Set<string>();
 for(const o of selected.values())for(const r of o.relations){if(r.type!=='part_of')continue;const p=canonical(b,r.target);if(!p||!selected.has(p.id))continue;let c=children.get(p.id);if(!c){c=new Set();children.set(p.id,c);}c.add(o.id);parents.add(o.id);}
 const order=(ids:Iterable<string>)=>[...ids].sort((a,c)=>cmp(selected.get(a)!.title,selected.get(c)!.title)||cmp(a,c));
 const roots=order([...selected.keys()].filter(id=>!parents.has(id))),seen=new Set<string>(),active=new Set<string>(),rows:TreeRow[]=[];
 let cycles=0,limited=false;
 type Step={id:string;depth:number;parent?:string;exit?:boolean};
 function walk(root:string){
  const todo:Step[]=[{id:root,depth:0}];
  while(todo.length){const s=todo.pop()!;if(s.exit){active.delete(s.id);continue;}if(rows.length>=cap){limited=true;return;}const object=selected.get(s.id)!;
   if(active.has(s.id)){cycles++;rows.push({object,depth:s.depth,kind:'cycle',parent:s.parent});continue;}
   if(seen.has(s.id)){rows.push({object,depth:s.depth,kind:'link',parent:s.parent});continue;}
   seen.add(s.id);rows.push({object,depth:s.depth,kind:'node',parent:s.parent});const next=order(children.get(s.id)??[]);
   if(s.depth>=maxDepth){if(next.length)limited=true;continue;}
   active.add(s.id);todo.push({...s,exit:true});for(let i=next.length-1;i>=0;i--)todo.push({id:next[i],depth:s.depth+1,parent:s.id});
  }
 }
 for(const id of roots){if(rows.length>=cap){limited=true;break;}walk(id);}
 // Rootless cyclic components remain visible, but are not called roots.
 let detached=0;for(const id of order(selected.keys())){if(limited)break;if(seen.has(id))continue;if(rows.length>=cap){limited=true;break;}detached++;walk(id);}
 return {rows,roots:roots.length,unique:seen.size,total:selected.size,cycles,detached,limited};
}
