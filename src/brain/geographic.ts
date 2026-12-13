import type {Column} from './dataset';
import type {View} from './model';
export type Point={lat:number;lon:number;row:number};
const number=(s:string)=>/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$/.test(s)?Number(s):NaN;
export function geographicRows(rows:string[][],columns:Column[],v:View){
 const index=(field:unknown)=>columns.findIndex(c=>c.name===field&&['number','integer'].includes(c.type));
 const lat=index(v.latitude),lon=index(v.longitude),route=v.kind==='route',time=columns.findIndex(c=>c.name===v.order_by&&c.type==='datetime');
 if(lat<0||lon<0||lat===lon||route&&time<0)throw Error('Unsupported geographic columns');
 if(rows.length>2000)throw Error('Geographic view row limit exceeded');
 let missingTime=0,invalidTime=0,missingCoordinates=0;
 const ordered=rows.flatMap((r,row)=>{
  if(!route)return [{r,row,t:row}];
  const s=r[time];if(!s){missingTime++;return [];}
  const t=/(?:Z|[+-]\d\d:\d\d)$/.test(s)?Date.parse(s):NaN;
  if(!Number.isFinite(t)){invalidTime++;return [];}
  return [{r,row,t}];
 }).sort((a,b)=>a.t-b.t||a.row-b.row);
 const segments:Point[][]=[];let segment:Point[]=[];
 for(const {r,row} of ordered){
  const y=number(r[lat]),x=number(r[lon]);
  if(!Number.isFinite(y)||!Number.isFinite(x)||Math.abs(y)>90||Math.abs(x)>180){missingCoordinates++;if(segment.length)segments.push(segment);segment=[];continue;}
  segment.push({lat:y,lon:x,row});
 }
 if(segment.length)segments.push(segment);
 return {segments,rows:rows.length,missingTime,invalidTime,missingCoordinates,route};
}
// Local equirectangular coordinate plot, not a navigation or basemap service.
export function geographicLayout(segments:Point[][],width:number,height:number){
 const all=segments.flat();if(!all.length||width<=32||height<=32)return [];
 const lons=all.map(p=>(p.lon+360)%360).sort((a,b)=>a-b);
 let largest=-1,start=lons[0];for(let i=0;i<lons.length;i++){const next=i+1<lons.length?lons[i+1]:lons[0]+360,gap=next-lons[i];if(gap>largest){largest=gap;start=next%360;}}
 const minLat=Math.min(...all.map(p=>p.lat)),maxLat=Math.max(...all.map(p=>p.lat)),cos=Math.max(.01,Math.cos((minLat+maxLat)*Math.PI/360));
 const x=(p:Point)=>(((p.lon+360)%360-start+360)%360)*cos;
 const xs=all.map(x),minX=Math.min(...xs),maxX=Math.max(...xs),dx=maxX-minX,dy=maxLat-minLat;
 const scale=Math.min((width-32)/Math.max(dx,1e-9),(height-32)/Math.max(dy,1e-9));
 return segments.map(s=>s.map(p=>({...p,x:width/2+(x(p)-(minX+maxX)/2)*scale,y:height/2+((minLat+maxLat)/2-p.lat)*scale})));
}
