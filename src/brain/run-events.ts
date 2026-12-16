import {record} from './graph-profiles';
import type {Source} from './model';

// Treat a citation as a lookup hint only. Never follow its URL or change snapshots.
export function routeReference(repository:string,proof:unknown){
  if(!record(proof)||proof.review!=='confirmed'||!Array.isArray(proof.sources))return;
  const matches=proof.sources.flatMap(source=>{
    if(!record(source)||typeof source.locator!=='string'||typeof source.selector!=='string')return [];
    const path=/^https:\/\/github\.com\/([^/]+\/[^/]+)\/blob\/(?:[a-f0-9]{40}|[a-f0-9]{64})\/(health\/coros\/\d{4}-\d\d-\d\d)\/activities\.jsonl$/i.exec(source.locator);
    const id=/^LabelId (\d{1,32})$/.exec(source.selector);
    if(!path||!id||path[1].toLowerCase()!==repository.toLowerCase())return [];
    return [{dir:path[2],id:id[1]}];
  });
  if(matches.length===1)return matches[0];
}

export async function eventRoute(source:Source,proof:unknown){
  const ref=routeReference(source.label,proof);
  if(!ref)return;
  const log=await source.read(ref.dir+'/activities.jsonl');
  const entries=log.split(/\r?\n/).filter(s=>s.trim()).map(s=>JSON.parse(s) as unknown)
    .filter(record).filter(row=>row.source_activity_label_id===ref.id);
  const file=entries[0]?.route_file;
  if(entries.length!==1||typeof file!=='string'||!/^routes\/[0-9]{1,32}\.gpx$/.test(file))return;
  return routeRows(await source.read(ref.dir+'/'+file));
}

// Bounded subset emitted by the COROS importer. Reject unsupported segments
// rather than drawing a straight line across a break.
export function routeRows(gpx:string){
  if(gpx.length>524288||gpx.includes('<!')||gpx.match(/<trkseg>/g)?.length!==1)return;
  const rows:string[][]=[];
  for(const point of gpx.matchAll(/<trkpt\s+([^>]+)>([^]*?)<\/trkpt>/g)){
    const lat=/\blat="(-?\d+(?:\.\d+)?)"/.exec(point[1])?.[1];
    const lon=/\blon="(-?\d+(?:\.\d+)?)"/.exec(point[1])?.[1];
    const time=/<time>([^<]+)<\/time>/.exec(point[2])?.[1];
    if(!lat||!lon||Math.abs(Number(lat))>90||Math.abs(Number(lon))>180||
      !time||!/(Z|[+-]\d\d:\d\d)$/.test(time)||!Number.isFinite(Date.parse(time)))return;
    rows.push([time,lat,lon]);
  }
  if(rows.length<2||rows.length!==gpx.match(/<trkpt\b/g)?.length)return;
  return rows.length<=2000?rows:Array.from({length:2000},(_,i)=>rows[Math.round(i*(rows.length-1)/1999)]);
}
