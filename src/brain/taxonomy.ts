import {arr,dict,isId,canonical,cmp,current,list,type Brain,type Dict,type Obj} from './model';

export function resultCategory(b:Brain,o:Obj){
 const ids=b.taxonomy.ids(o);
 if(!ids.length||b.invalid)return;
 // A malformed derivation must not prevent browsing unrelated search results.
 function usable(item:Obj){
  try{return item.status==='active'&&current(b,item);}catch{return false;}
 }
 if(!usable(o))return;
 const categories=b.taxonomy.ordered(ids).filter(usable);
 if(categories.length)return categories[0].title+(categories.length>1?' +'+(categories.length-1):'');
}
export const TAXONOMY_FEATURE='brain:taxonomy-v1';
const keys=['categories_all','categories_any','categories_none'] as const;
export function categoryMarker(raw:Dict):Dict|undefined{
 const profiles=raw.profiles===undefined?{}:dict(raw.profiles);
 if(profiles['brain:taxonomy']===undefined)return undefined;
 const profile=dict(profiles['brain:taxonomy']),data=dict(profile.data);
 if(profile.version!==1||Object.keys(profile).some(k=>!['version','data'].includes(k))||Object.keys(data).some(k=>k!=='kind')||(data.kind!==undefined&&data.kind!=='category'))throw Error('Unsupported taxonomy profile');
 if(data.kind==='category'){if(raw.type!=='concept')throw Error('Category must be a concept');return profile;}
 if(!['concept','collection'].includes(String(raw.type)))throw Error('Invalid taxonomy profile type');
 return undefined;
}
function categoryIds(value:unknown,allowEmpty=false){const a=arr(value);if(a.length>100||(!allowEmpty&&!a.length)||!a.every(isId)||new Set(a).size!==a.length)throw Error('Invalid classification IDs');return a as string[];}
export class Taxonomy{
 readonly categories=new Map<string,Obj>();
 readonly parents=new Map<string,Set<string>>();
 readonly children=new Map<string,Set<string>>();
 readonly assignments=new Map<string,Set<string>>();
 readonly missingParents=new Set<string>();
 readonly missingAssignments=new Set<string>();
 readonly missingFilters=new Set<string>();
 get incomplete(){return this.missingAssignments.size>0||this.missingParents.size>0;}
 private direct=new Map<string,Set<string>>();
 constructor(private b:Pick<Brain,'objects'|'redirects'>,readonly enabled:boolean){
  for(const o of b.objects.values())if(categoryMarker(o.raw)){if(!enabled)throw Error('Taxonomy feature declaration missing');this.categories.set(o.id,o);this.children.set(o.id,new Set());this.direct.set(o.id,new Set());}
  for(const o of b.objects.values()){
   const raw=o.raw,cat=this.categories.has(o.id);
   if(raw.classifications!==undefined&&!enabled)throw Error('Taxonomy feature declaration missing');
   const assigned=new Set(raw.classifications===undefined?[]:categoryIds(raw.classifications).flatMap(id=>{if(!canonical(b,id)){this.missingAssignments.add(o.id);return [];}return [this.resolve(id)];}));
   if(cat&&raw.classifications!==undefined)throw Error('Category hierarchy uses part_of, not classifications');
   this.assignments.set(o.id,assigned);for(const id of assigned)this.direct.get(id)!.add(o.id);
   if(cat){const parents=new Set(o.relations.filter(r=>r.type==='part_of').flatMap(r=>{if(!canonical(b,r.target)){this.missingParents.add(o.id);return [];}return [this.resolve(r.target)];}));this.parents.set(o.id,parents);for(const p of parents)this.children.get(p)!.add(o.id);}
   if(o.type==='collection'){
    const q=dict(o.data.query??{}),ps=list(o.data.projections??[]);
    const uses=keys.some(k=>Object.hasOwn(q,k))||Object.hasOwn(q,'include_descendants')||ps.some(p=>p.group_by==='category'||(p.select!==undefined&&arr(p.select).includes('classifications')));
    if(uses&&!enabled)throw Error('Taxonomy feature declaration missing');
   }
  }
  const remaining=new Map([...this.parents].map(([id,ps])=>[id,ps.size])),ready=[...remaining].filter(([,n])=>n===0).map(([id])=>id);let visited=0;
  while(ready.length){const id=ready.pop()!;visited++;for(const c of this.children.get(id)!){const n=remaining.get(c)!-1;remaining.set(c,n);if(n===0)ready.push(c);}}
  if(visited!==this.categories.size)throw Error('Classification hierarchy cycle');
  for(const o of b.objects.values())if(o.type==='collection')this.validateQuery(dict(o.data.query??{}),o.id);
 }
 resolve(id:string){const o=canonical(this.b,id);if(!o||!this.categories.has(o.id))throw Error('Classification target is not a category: '+id);return o.id;}
 validateQuery(q:Dict,owner?:string){
  const has=keys.some(k=>Object.hasOwn(q,k));
  if(Object.hasOwn(q,'include_descendants')&&(!has||typeof q.include_descendants!=='boolean'))throw Error('Invalid include_descendants');
  for(const k of keys)if(Object.hasOwn(q,k))for(const id of categoryIds(q[k],k==='categories_none')){if(owner&&!canonical(this.b,id))this.missingFilters.add(owner);else this.resolve(id);}
  return has;
 }
 members(id:string,recursive:boolean){
  const seen=new Set<string>(),result=new Set<string>(),pending=[this.resolve(id)];
  while(pending.length){const c=pending.pop()!;if(seen.has(c))continue;seen.add(c);for(const m of this.direct.get(c)!)result.add(m);if(recursive)for(const child of this.children.get(c)!)pending.push(child);}
  return result;
 }
 select(q:Dict):Set<string>|undefined{
  if(!this.validateQuery(q))return undefined;
  const ids=(key:typeof keys[number])=>[...new Set(q[key]===undefined?[]:categoryIds(q[key],key==='categories_none').map(i=>this.resolve(i)))];
  const recursive=q.include_descendants===true;let selected:Set<string>|undefined;
  const intersect=(a:Set<string>)=>{selected=selected===undefined?a:new Set([...selected].filter(id=>a.has(id)));};
  for(const c of ids('categories_all'))intersect(this.members(c,recursive));
  if(q.categories_any!==undefined){const union=new Set<string>();for(const c of ids('categories_any'))for(const id of this.members(c,recursive))union.add(id);intersect(union);}
  selected??=new Set(this.assignments.keys());
  const excluded=ids('categories_none');
  for(const c of excluded)for(const id of this.members(c,recursive))selected.delete(id);
  if(excluded.length){
   for(const id of this.missingAssignments)selected.delete(id);
   if(recursive)for(const c of this.missingParents)for(const id of this.members(c,true))selected.delete(id);
  }
  return selected;
 }
 ids(o:Obj){return [...(this.assignments.get(o.id)??[])].sort(cmp);}
 ordered(ids:Iterable<string>){return [...ids].map(id=>this.categories.get(id)!).sort((a,b)=>cmp(a.title,b.title)||cmp(a.id,b.id));}
}
