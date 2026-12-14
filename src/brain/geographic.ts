import {compareInstants} from './instant';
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
 }).sort((a,b)=>(route?compareInstants(a.r[time],b.r[time]):0)||a.row-b.row);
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
export type Viewport={zoom:number;panX:number;panY:number};
export const initialViewport:Viewport={zoom:1,panX:0,panY:0};
export function geographicProjection(segments:Point[][],width:number,height:number,viewport:Viewport=initialViewport){
 const all=segments.flat();if(!all.length||!Number.isFinite(width)||!Number.isFinite(height)||width<=32||height<=32)return undefined;
 const lons=all.map(p=>(p.lon+360)%360).sort((a,b)=>a-b);
 let largest=-1,start=lons[0];for(let i=0;i<lons.length;i++){const next=i+1<lons.length?lons[i+1]:lons[0]+360,gap=next-lons[i];if(gap>largest){largest=gap;start=(lons[i]+gap/2)%360;}}
 const minLat=Math.min(...all.map(p=>p.lat)),maxLat=Math.max(...all.map(p=>p.lat)),cos=Math.max(.01,Math.cos((minLat+maxLat)*Math.PI/360));
 const wrapped=(p:Point)=>((p.lon+360)%360-start+360)%360;
 const x=(p:Point)=>wrapped(p)*cos;
 const xs=all.map(x),minX=Math.min(...xs),maxX=Math.max(...xs),dx=maxX-minX,dy=maxLat-minLat;
 const scale=Math.min((width-32)/Math.max(dx,0.0001),(height-32)/Math.max(dy,0.0001))*Math.min(8,Math.max(.125,viewport.zoom));
 return (p:Point)=>({...p,wrappedLongitude:wrapped(p),x:width/2+(x(p)-(minX+maxX)/2)*scale+viewport.panX*width,y:height/2+((minLat+maxLat)/2-p.lat)*scale+viewport.panY*height});
}

export function geographicLayout(segments:Point[][],width:number,height:number,viewport:Viewport=initialViewport){
 const project=geographicProjection(segments,width,height,viewport);
 return project?segments.map(s=>s.map(project)):[];
}
export type ScreenPoint={x:number;y:number};
// Liang-Barsky clipping; do not draw huge offscreen native views.
export function clipSegment(a:ScreenPoint,b:ScreenPoint,width:number,height:number){
 const dx=b.x-a.x,dy=b.y-a.y;let lo=0,hi=1;
 for(const [p,q] of [[-dx,a.x],[dx,width-a.x],[-dy,a.y],[dy,height-a.y]]){
  if(p===0){if(q<0)return undefined;continue;}const t=q/p;if(p<0)lo=Math.max(lo,t);else hi=Math.min(hi,t);if(lo>hi)return undefined;
 }
 return [{x:a.x+lo*dx,y:a.y+lo*dy},{x:a.x+hi*dx,y:a.y+hi*dy}] as const;
}
export function coastSegments(lines:readonly (readonly (readonly number[])[])[],project:NonNullable<ReturnType<typeof geographicProjection>>,width:number,height:number){
 const result:NonNullable<ReturnType<typeof clipSegment>>[]=[];
 for(const line of lines)for(let i=1;i<line.length;i++){
  const [x,y]=line[i-1],[u,v]=line[i];if(Math.abs(x-u)>180)continue;
  const a=project({lon:x,lat:y,row:0}),b=project({lon:u,lat:v,row:0});
  // Reject artificial lines crossing the projection seam.
  if(Math.abs(a.wrappedLongitude-b.wrappedLongitude)>180)continue;
  const pair=clipSegment(a,b,width,height);if(pair)result.push(pair);if(result.length>=1000)return {segments:result,limited:true};
 }
 return {segments:result,limited:false};
}
