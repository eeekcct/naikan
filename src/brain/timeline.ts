import {compareInstants} from './instant';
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
 rows.sort((a,b)=>compareInstants(a.date,b.date)||cmp(a.object.id,b.object.id));
 return {rows,total:items.length};
}

// Preserve date-only values and disclose the UTC display timezone for instants.
export function formatTimelineDate(value:string,language:'ja'|'en'){
 const date=new Date(value);if(!Number.isFinite(date.getTime()))return value;
 const dateOnly=/^[0-9]{4}-[0-9]{2}-[0-9]{2}$/.test(value);
 try{return new Intl.DateTimeFormat(language==='ja'?'ja-JP':'en-GB',{timeZone:'UTC',year:'numeric',month:'short',day:'numeric',...(dateOnly?{}:{hour:'2-digit',minute:'2-digit',hourCycle:'h23',timeZoneName:'short'})}).format(date);}catch{return value;}
}
