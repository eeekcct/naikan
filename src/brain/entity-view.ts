import {neighborhood,entityKind,occurrence,type Neighbor} from './entity-graph';
import type {Brain,Obj} from './model';

export const groupLabels={
  components:['Components','構成要素'],host:['System','構成対象'],configurations:['Configurations','構成記録'],
  purchases:['Purchased items','購入品'],seller:['Seller','販売者'],actors:['Participants','行為者'],
  locations:['Location','所在地'],miscSubjects:['Other subjects','その他の対象'],
  study:['Learning notes','学習メモ'], books:['Books','関連書籍'],
  projects:['Projects','開発プロジェクト'], subjects:['Technology and services','技術・サービス'],
  characters:['Characters','登場人物'], titles:['Media titles','関連する作品名'],
  originals:['Source titles','原作'], works:['Related works','関連作品'],
  devices:['Individual items','個体'], models:['Product models','製品型'],
  gear:['Equipment','機材'], places:['Places and organizations','場所・事業者'],
  people:['People','人物'], notes:['Notes and sources','メモ・参照資料'],
  events:['Events','出来事'], other:['Other links','その他のつながり'],
} as const;
type Group=keyof typeof groupLabels;
const priorities:Partial<Record<string,Group[]>>={
  technology:['study','projects','books','subjects'],service:['projects','study','subjects'],
  character:['originals','works','characters'], 'media-title':['works','characters','titles'],
  work:['originals','characters','works'],book:['subjects','study','books'],
  item:['models','devices','projects'], 'product-model':['devices','models','projects'],
  project:['subjects','projects','study','books'],place:['places','people','notes'],
  organization:['places','people','notes'],person:['places','gear','projects'],
};
export function linkType(o:Obj){return entityKind(o)||o.type;}

function section(source:Obj,{item,direction,roles,typed,opposite,section:context}:Neighbor):Group {
  const outgoing=direction==='out'?roles:opposite;
  if(context){
    if(context==='configuration')return 'configurations';
    if(outgoing?.includes('brain:configuration-of'))return 'host';
    if(outgoing?.includes('brain:component'))return 'components';
    if(outgoing?.includes('brain:seller'))return 'seller';
    if(outgoing?.includes('brain:actor'))return 'actors';
    if(outgoing?.includes('brain:located-in'))return 'locations';
    if(outgoing?.includes('brain:item')&&occurrence(source).kind==='purchase')return 'purchases';
  }
  if(typed&&outgoing?.some(role=>role==='brain:based-on'||role==='brain:character-of'))return 'originals';
  const subject=linkType(source);
  if(occurrence(item).kind)return 'events';
  switch(linkType(item)){
    case 'tool':case 'software':case 'language':case 'technology':case 'service':return 'subjects';
    case 'project':return 'projects';
    case 'book':return 'books';
    case 'work':return 'works';
    case 'character':return 'characters';
    case 'media-title':{
      // A source for one work can also occur in a studio list or a reading note.
      if(typed||direction!=='out'||!roles.includes('references'))return 'titles';
      if(subject==='character'&&item.tags.includes('source-title'))return 'originals';
      if(source.type==='work'&&[item.title,...item.aliases].some(title=>source.tags.includes('source-work:'+title)))
        return 'originals';
      return 'titles';
    }
    case 'item':return ['item','product-model'].includes(subject)?'devices':'gear';
    case 'product-model':return 'models';
    case 'organization':case 'place':return 'places';
    case 'person':return 'people';
    default:
      if(context==='subject')return 'miscSubjects';
      if(item.tags.includes('learning'))return 'study';
      return item.content.length||['concept','preference','record'].includes(item.type)?'notes':'other';
  }
}

// Group only direct edges. Preserve the reader's ordering inside each section.
export function groupLinks(subject:Obj,links:Neighbor[]){
  const kind=linkType(subject);
  const groups=new Map<Group,Neighbor[]>();
  for(const link of links){
    const key=section(subject,link);
    const list=groups.get(key);
    if(list)list.push(link);
    else groups.set(key,[link]);
  }
  const first=Object.hasOwn(priorities,kind)?priorities[kind]??[]:[];
  const order=new Set<Group>(['host','components','configurations','purchases','seller','actors',...first,...Object.keys(groupLabels) as Group[]]);
  let offset=0;
  return [...order].flatMap(key=>{
    const items=groups.get(key);
    if(!items)return [];
    const start=offset;
    offset+=items.length;
    return [{key,items,start}];
  });
}

export const roleKey=(direction:Neighbor['direction'],role:string)=>direction+'|'+role;

// Collapse reciprocal rows only in the UI. Retain direction for filtering,
// source previews and trail labels. History wins when a dated event links back.
export function combineNeighbors(rows:Neighbor[]){
  const byId=new Map<string,Neighbor>();
  for(const row of rows){
    const prior=byId.get(row.item.id);
    if(!prior)byId.set(row.item.id,{...row});
    else if(prior.direction!==row.direction){prior.opposite=row.roles;if(row.quantities)prior.oppositeQuantities=row.quantities;if(row.qualified)prior.oppositeQualified=true;}
  }
  return [...byId.values()];
}

export function rolesOf(rows:Neighbor[]){
  const result=new Map<string,{direction:Neighbor['direction'];role:string}>();
  for(const {direction,roles,opposite} of rows){
    const other=direction==='in'?'out':'in';
    for(const role of opposite??[])result.set(roleKey(other,role),{direction:other,role});
    for(const role of roles)result.set(roleKey(direction,role),{direction,role});
  }
  return result;
}

function normalized(s:string){return s.normalize('NFKC').toLowerCase();}
function matchesRole(row:Neighbor,role:string){
  if(!role)return true;
  const other=row.direction==='in'?'out':'in';
  return row.roles.some(r=>roleKey(row.direction,r)===role)||
    !!row.opposite?.some(r=>roleKey(other,r)===role);
}
export function filterLinks(rows:Neighbor[],kind:string,role:string,query:string){
  const q=normalized(query.trim());
  return rows.filter(row=>
    (!kind||kind===linkType(row.item))&&matchesRole(row,role)&&
    (!q||[row.item.title,...row.item.aliases].some(value=>normalized(value).includes(q))));
}

// The graph supplies newest first with unknown dates last. Keep unknown dates
// separate, including when the user switches the timeline to oldest first.
export function eventRows(history:Neighbor[],kind:string,role:string,oldest:boolean){
  const result=history.filter(row=>(!kind||occurrence(row.item).kind===kind)&&
    matchesRole(row,role));
  if(!oldest)return result;
  const index=result.findIndex(row=>!occurrence(row.item).on);
  if(index<0)return result.reverse();
  return [...result.slice(0,index).reverse(),...result.slice(index)];
}

// Traverse only the selected branch. The snapshot index already resolves redirects,
// combines roles and excludes stale or unavailable targets. Never infer a new edge.
export function nextLinks(b:Brain,root:Obj,path:Neighbor[]){
  const visited=new Set([root.id,...path.map(row=>row.item.id)]);
  const current=path.at(-1)?.item??root;
  return neighborhood(b,current).filter(row=>!visited.has(row.item.id));
}
