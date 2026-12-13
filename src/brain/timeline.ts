import {dict,cmp,type Obj,type View} from './model';
// Brain Protocol presentation.md: date_field, never storage modification time.
export function timelineRows(items:readonly Obj[],view:View){
 const field=view.date_field;
 if(typeof field!=='string'||!field.trim()||field.length>64)return undefined;
 const rows=items.flatMap(object=>{
  const raw=field==='created_at'||field==='updated_at'?object.raw[field]:dict(object.raw.temporal??{})[field];
  if(typeof raw!=='string')return [];
  const instant=Date.parse(raw);return Number.isFinite(instant)?[{object,date:raw,instant}]:[];
 });
 rows.sort((a,b)=>a.instant-b.instant||cmp(a.object.id,b.object.id));
 return {rows,total:items.length};
}
