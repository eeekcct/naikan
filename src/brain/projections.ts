import {collectionResult,collection,cmp,dict,list,str,arr,current,type Brain,type Obj,type View} from './model';
export function projection(o:Obj,id:string){const p=list(o.data.projections??[]).find(v=>v.id===id);if(!p)throw Error('Unknown projection');return p;}
export function expandView(o:Obj,v:View):View{if(v.projection===undefined)return v;const p=projection(o,str(v.projection));if(p.kind==='objects'){if(!['list','summary','bookshelf'].includes(v.kind))throw Error('Incompatible projection');return v;}if(p.kind==='metric'&&v.kind==='metric')return {...v,dataset:p.dataset,field:p.field,operation:p.operation};if(p.kind==='rollup'&&v.kind==='rollup-chart')return {...v,dataset:p.dataset,aggregate:p.aggregate};throw Error('Incompatible projection');}
export function projectionItems(b:Brain,o:Obj,v:View){const projected=v.projection!==undefined&&['list','summary','bookshelf'].includes(v.kind);
 const p=projected?projection(o,str(v.projection)):{};
 if(projected&&p.kind!=='objects')throw Error('Incompatible projection');
 const source=collectionResult(b,o,p.sort),all=source.items,result={...source,matched:all.length};
 if(p.limit!==undefined&&(typeof p.limit!=='number'||!Number.isSafeInteger(p.limit)||p.limit<1||p.limit>10000))throw Error('Invalid projection limit');const items=all.slice(0,typeof p.limit==='number'?p.limit:all.length);if(p.group_by===undefined)return {...result,items,groups:undefined};const field=str(p.group_by);if(!['type','status','shelf','category'].includes(field))throw Error('Unsupported grouping');if(field==='category'&&items.some(x=>b.taxonomy.missingAssignments.has(x.id)))return {...result,items,partialCategories:true,groups:undefined};
 const groups=new Map<string|null,Obj[]>();for(const a of items){const value=field==='shelf'?(a.type==='work'?a.data.shelf:null):dict(a.raw)[field];const direct=field==='category'?b.taxonomy.ids(a):[typeof value==='string'?value:null];for(const key of direct.length?direct:[null]){const members=groups.get(key)??[];members.push(a);groups.set(key,members);}}return {...result,items,groups:[...groups.entries()].sort(([a],[b])=>a===b?0:a===null?1:b===null?-1:cmp(a,b))};}
export function projectionView(o:Obj,id:string):View{const p=projection(o,id);return expandView(o,{kind:p.kind==='metric'?'metric':p.kind==='rollup'?'rollup-chart':'list',projection:id});}

// Structured result fields are independent from renderer display metadata.
export function objectProjection(b:Brain,o:Obj,id:string){
 if(!current(b,o))throw Error('Derived collection is stale');
 const p=projection(o,id);if(p.kind!=='objects')throw Error('Not an objects projection');
 const all=collection(b,o,p.sort),result=projectionItems(b,o,{kind:'list',projection:id});
 const keys=p.select===undefined?['title','type','status','revision']:arr(p.select).map(str);if(new Set(keys).size!==keys.length)throw Error('Duplicate projection field');
 if(result.partialCategories||keys.includes('classifications')&&result.items.some(a=>b.taxonomy.missingAssignments.has(a.id)))throw Error('Incomplete classifications');
 const field=(a:Obj,k:string):unknown=>{if(k==='classifications')return b.taxonomy.ids(a);if(k==='shelf')return a.type==='work'?a.data.shelf??null:null;if(!['title','type','status','summary','tags','aliases','created_at','updated_at','scope','temporal','revision'].includes(k))throw Error('Unsupported selected field');return a.raw[k]??null;};
 return {kind:'objects',source:{object:o.id,revision:o.revision},matched:all.length,returned:result.items.length,items:result.items.map(a=>({id:a.id,...Object.fromEntries(keys.map(k=>[k,field(a,k)]))})),stale_ids:result.items.filter(a=>!current(b,a)).map(a=>a.id),...(result.groups?{groups:result.groups.map(([key,items])=>({key,ids:items.map(a=>a.id)}))}:{})};
}
