import {canonical,views,isId,type Brain} from './model';
export type Tab={target:string;view?:string;label:string;icon:'book'|'folder'|'chart'|'document'};
export const ICONS:Tab['icon'][]=['book','folder','chart','document'];
export function scope(b:Brain){return (b.source.identity??'demo')+'.'+b.id;}
export function decodeTabs(raw:string|null):Tab[]|null{
 if(raw===null)return null;
 try{const v:unknown=JSON.parse(raw);if(!Array.isArray(v)||v.length>3)return null;
 const result:Tab[]=[];for(const t of v){if(!t||typeof t!=='object'||!isId(t.target)||(t.view!==undefined&&!isId(t.view))||typeof t.label!=='string'||!t.label.trim()||t.label.length>16||!ICONS.includes(t.icon))return null;result.push({target:t.target,...(t.view?{view:t.view}:{}),label:t.label,icon:t.icon});}
 return new Set(result.map(t=>t.target+':'+(t.view??''))).size===result.length?result:null;}catch{return null;}
}
export function resolveTab(b:Brain,t:Tab){const object=canonical(b,t.target);if(!object||object.status!=='active')return null;if(t.view===undefined)return {object,index:undefined};if(object.type!=='collection')return null;try{const index=views(object).findIndex(v=>v.id===t.view);return index<0?null:{object,index};}catch{return null;}}
export function defaultTabs(b:Brain):Tab[]{return b.home.flatMap(id=>{const o=canonical(b,id);if(!o||o.type!=='collection'||o.status!=='active')return [];let icon:Tab['icon']='folder';try{if(views(o).some(v=>v.kind==='bookshelf'))icon='book';else if(views(o).some(v=>v.kind==='chart'||v.kind==='metric'))icon='chart';}catch{return [];}return [{target:o.id,label:o.title.slice(0,16),icon}];}).slice(0,3);}
