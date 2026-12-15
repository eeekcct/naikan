import {canonical,current,views,isId,list,type Obj,type Brain,type EntryPoint} from './model';
export type Tab={target:string;view?:string;projection?:string;entry?:string;label:string;icon:'book'|'folder'|'chart'|'document'};
export const ICONS:Tab['icon'][]=['book','folder','chart','document'];
export function scope(b:Brain){return (b.source.identity??'demo')+'.'+b.id;}
export function decodeTabs(raw:string|null):Tab[]|null{
 if(raw===null)return null;
 try{const v:unknown=JSON.parse(raw);if(!Array.isArray(v)||v.length>3)return null;
 const result:Tab[]=[];for(const t of v){if(!t||typeof t!=='object'||!isId(t.target)||(t.view!==undefined&&!isId(t.view))||(t.projection!==undefined&&!isId(t.projection))||(t.entry!==undefined&&!isId(t.entry))||(t.view!==undefined&&t.projection!==undefined)||typeof t.label!=='string'||!t.label.trim()||t.label.length>16||!ICONS.includes(t.icon))return null;result.push({target:t.target,...(t.view?{view:t.view}:{}),...(t.projection?{projection:t.projection}:{}),...(t.entry?{entry:t.entry}:{}),label:t.label,icon:t.icon});}
 return new Set(result.map(t=>tabId(t))).size===result.length?result:null;}catch{return null;}
}
export const tabId=(t:Tab)=>t.entry?'entry:'+t.entry:t.target+':'+(t.view?'view:'+t.view:t.projection?'projection:'+t.projection:'object');
export function resolveTab(b:Brain,t:Tab){const entry=t.entry?b.entryPoints?.find(e=>e.id===t.entry):undefined;if(t.entry&&(!entry||entry.unavailable||!matches(b,t.target,entry.target)))return null;const target=entry??t;const object=canonical(b,target.target);if(!object)return null;if(target.projection!==undefined){if(object.type!=='collection'||!list(object.data.projections??[]).some(p=>p.id===target.projection))return null;return {object,index:undefined,projection:target.projection};}if(target.view===undefined)return {object,index:undefined,projection:undefined};if(object.type!=='collection')return null;try{const index=views(object).findIndex(v=>v.id===target.view);return index<0?null:{object,index,projection:undefined};}catch{return null;}}
function matches(b:Brain,from:string,to:string){return from===to||!!canonical(b,from)&&canonical(b,from)===canonical(b,to);}
export function entryTab(b:Brain,e:EntryPoint):Tab{const o=canonical(b,e.target);let icon:Tab['icon']=o?.type==='work'?'book':o?.type==='collection'?'folder':'document';try{const v=o?.type==='collection'?views(o).find(v=>v.id===e.view):undefined;const p=o?.type==='collection'&&e.projection?listProjection(o,e.projection):undefined;if(v?.kind==='bookshelf'||(o?.type==='collection'&&!v&&!p&&views(o).some(v=>v.kind==='bookshelf')))icon='book';else if(v?.kind.includes('chart')||v?.kind==='metric'||p==='rollup'||p==='metric')icon='chart';}catch{/* safe default */}return {entry:e.id,target:e.target,view:e.view,projection:e.projection,label:e.label.slice(0,16),icon};}
export function defaultTabs(b:Brain):Tab[]{if(b.entryPoints!==undefined)return b.entryPoints.filter(e=>!e.unavailable).map(e=>entryTab(b,e)).slice(0,3);return b.home.flatMap(id=>{const o=canonical(b,id);if(!o||o.type!=='collection'||o.status!=='active')return [];let icon:Tab['icon']='folder';try{if(views(o).some(v=>v.kind==='bookshelf'))icon='book';else if(views(o).some(v=>v.kind==='chart'||v.kind==='metric'))icon='chart';}catch{return [];}return [{target:o.id,label:o.title.slice(0,16),icon}];}).slice(0,3);}

function listProjection(o:Obj,id:string){return list(o.data.projections??[]).find(p=>p.id===id)?.kind;}

function original(b:Brain,t:Tab){
 const e=b.entryPoints?.find(x=>x.id===t.entry&&matches(b,t.target,x.target));
 return e?entryTab(b,e):undefined;
}
export function encodePins(b:Brain,tabs:Tab[]){
 return JSON.stringify({version:1,pins:tabs.map(t=>{
  const base=original(b,t);
  if(!base)return t;
  return {...t,label:base.label===t.label?undefined:t.label,icon:base.icon===t.icon?undefined:t.icon};
 })});
}
export function readPins(b:Brain,raw:string|null){
 if(!raw||raw.length>12800)return null;
 try{
  const v=JSON.parse(raw);
  if(Array.isArray(v))return decodeTabs(raw);
  if(v.version!==1||!Array.isArray(v.pins)||v.pins.length>3)return null;
  return decodeTabs(JSON.stringify(v.pins.map((t:Tab)=>{
    if(!t.entry)return t;
    const base=original(b,t);
    return {...t,label:t.label??base?.label??t.entry.slice(0,16),icon:t.icon??base?.icon??'folder'};
  })));
 }catch{return null;}
}

// A book icon may also link to a single work. Follow the resolved view.
export function shelfDestination(b: Brain, tabs: Tab[]): Tab | undefined {
  function isShelf(tab: Tab) {
    try {
      const dest = resolveTab(b, tab);
      if (!dest || dest.projection || dest.object.type !== 'collection' ||
          dest.object.status !== 'active' || !current(b, dest.object)) return false;
      const choices = views(dest.object);
      const index = dest.index ?? Math.max(0, choices.findIndex(v => v.id === dest.object.data.default_view));
      return choices[index]?.kind === 'bookshelf';
    } catch {
      return false;
    }
  }
  const pinned = tabs.find(isShelf);
  if (pinned) return pinned;
  for (const entry of b.entryPoints ?? []) {
    if (entry.unavailable) continue;
    const tab = entryTab(b, entry);
    if (isShelf(tab)) return tab;
  }
  return defaultTabs(b).find(isShelf);
}
