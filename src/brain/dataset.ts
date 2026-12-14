import { tableModel } from '../core/reader-content';
import { dict,list,str,content,canonical,collection,current,utf8,fullObject,safePath,type Brain,type Obj,type View } from './model';
import { descriptor, exactBytes, verifyBytes } from './index-cache';
import { objectPath } from './storage';

export type Column={name:string;type:string;unit?:string};
type Window={offset:number;limit:number};

function csv(bytes:Uint8Array,columns:Column[]) {
  const r=tableModel(bytes,'csv');
  if(r.status!=='ready') throw Error('Invalid CSV');
  const [header,...rows]=r.rows;
  if(!header||header.length!==columns.length||!columns.every((x,i)=>x.name===header[i])||
    rows.some(row=>row.length!==header.length)||new Set(header).size!==header.length) throw Error('CSV structure mismatch');
  for (const row of rows) for (let i=0;i<row.length;i++) {
    const v=row[i], type=columns[i].type;
    if (!v) continue;
    if ((type==='integer'&&!/^[+-]?\d+$/.test(v)) ||
        (type==='number'&&(!/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$/.test(v)||!Number.isFinite(Number(v)))) ||
        (type==='boolean'&&v!=='true'&&v!=='false') ||
        (type==='datetime'&&(!/(Z|[+-]\d\d:\d\d)$/i.test(v)||!Number.isFinite(Date.parse(v))))) throw Error('Invalid CSV value');
  }
  return rows;
}

export async function dataTable(b:Brain,object:Obj,window?:Window) {
  const o=await fullObject(b,object);
  if (b.invalid||!current(b,o)||o.type!=='dataset') throw Error('Dataset unavailable or stale');
  const columns:Column[]=list(o.data.columns).map(x=>({name:str(x.name),type:str(x.type),unit:typeof x.unit==='string'?x.unit:undefined}));
  const offset=window?.offset??0, limit=window?.limit??10000, end=offset+limit;
  if (!Number.isSafeInteger(offset)||offset<0||!Number.isSafeInteger(limit)||limit<1||limit>10000) throw Error('Invalid table window');
  const result=(rows:string[][],total:number)=>({columns,rows,offset,total,nextOffset:end<total?end:null});
  if (o.data.parts===undefined) {
    const path=str(o.data.path), c=o.content.find(x=>x.path===path&&x.media_type==='text/csv');
    if(!c) throw Error('CSV unavailable');
    const all=csv(utf8(await content(b,o,c)),columns);
    return result(all.slice(offset,end),all.length);
  }
  const parts=list(o.data.parts), paths=new Set<string>();
  if (!parts.length || 'path' in o.data) throw Error('Invalid dataset binding');
  const rows:string[][]=[];
  let total=0, bytesRead=0, files=0;
  for(const part of parts) {
    const path=str(part.path), d=descriptor(part), n=part.rows, start=total;
    if(!safePath(path)||paths.has(path)||!o.content.some(c=>c.path===path&&c.media_type==='text/csv'&&c.role==='primary')||
       typeof n!=='number'||!Number.isSafeInteger(n)||n<0||!Number.isSafeInteger(total+n)) throw Error('Invalid CSV part');
    paths.add(path);
    total+=n;
    if(window && (start>=end||total<=offset||!n)) continue;
    if((!window&&total>10000)||++files>64||(bytesRead+=d.size)>5*1024*1024) throw Error('Dataset read budget exceeded');
    const bytes=await exactBytes(b.source,objectPath(b,o.id,path));
    if(b.invalid) throw Error('Snapshot index invalid');
    verifyBytes(bytes,d);
    const parsed=csv(bytes,columns);
    if(parsed.length!==n) throw Error('CSV row count mismatch');
    rows.push(...parsed.slice(Math.max(0,offset-start),end-start));
  }
  return result(rows,total);
}

export async function datasetView(b:Brain,o:Obj,v:View,window?:Window){
  const target=canonical(b,str(v.dataset));
  if(!target||target.type!=='dataset'||!collection(b,o).some(x=>x.id===target.id)||!current(b,target))throw Error('Dataset unavailable or stale');
  return dataTable(b,target,v.kind==='table'?window:undefined);
}
export function metric(rows:string[][],cols:Column[],field:string,op:string){const i=cols.findIndex(c=>c.name===field);if(i<0)throw Error('Unknown field');const c=cols[i],values=rows.map(r=>r[i]).filter(v=>v!=='');if(op==='count')return {value:values.length,unit:'1',count:values.length,rows:rows.length};if(!['integer','number'].includes(c.type)||!['sum','mean','min','max'].includes(op))throw Error('Unsupported aggregation');const xs=values.map(v=>{if(!/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$/.test(v))throw Error('Invalid numeric value');const n=Number(v);if(!Number.isFinite(n)||(c.type==='integer'&&!Number.isSafeInteger(n)))throw Error('Invalid numeric value');return n;});let value:number|null=null;if(xs.length){if(op==='min'||op==='max')value=xs.reduce((a,b)=>op==='min'?Math.min(a,b):Math.max(a,b));else{let sum=0;for(const x of xs){sum+=x;if(!Number.isFinite(sum))throw Error('Aggregate overflow');}value=op==='mean'?sum/xs.length:sum;}}return {value:value===0?0:value,unit:c.unit??null,count:xs.length,rows:rows.length};}
export function rollup(rows:string[][],columns:Column[],a:unknown){const r=dict(a),i=columns.findIndex(c=>c.name===r.time_field&&c.type==='datetime'),n=r.interval==='day'?10:r.interval==='month'?7:r.interval==='year'?4:0;if(i<0||!n||r.timezone!=='UTC')throw Error('Unsupported rollup');let missing=0;const groups=new Map<string,string[][]>();for(const row of rows){if(!row[i]){missing++;continue;}if(!/(?:[Zz]|[+-]\d\d:\d\d)$/.test(row[i]))throw Error('Missing time offset');const d=new Date(row[i]);if(!Number.isFinite(d.getTime()))throw Error('Invalid datetime');const key=d.toISOString().slice(0,n),g=groups.get(key)??[];g.push(row);groups.set(key,g);}return {missing,buckets:[...groups.keys()].sort().map(key=>({label:key,...metric(groups.get(key)!,columns,str(r.field),str(r.operation))}))};}
