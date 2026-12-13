import {current,fullObject,safePath,type Brain,type Content,type Obj} from './model';

const LIMIT=512*1024, PIXELS=4*1024*1024;
const signature=[137,80,78,71,13,10,26,10];
const alphabet='ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
function base64(bytes:Uint8Array){
 const parts:string[]=[];
 for(let i=0;i<bytes.length;i+=3){
  const n=(bytes[i]<<16)|((bytes[i+1]??0)<<8)|(bytes[i+2]??0);
  parts.push(alphabet[(n>>>18)&63]+alphabet[(n>>>12)&63]+(i+1<bytes.length?alphabet[(n>>>6)&63]:'=')+(i+2<bytes.length?alphabet[n&63]:'='));
 }
 return parts.join('');
}
function crc32(bytes:Uint8Array,start:number,end:number){
 let crc=0xffffffff;
 for(let i=start;i<end;i++){crc^=bytes[i];for(let j=0;j<8;j++)crc=(crc>>>1)^((crc&1)?0xedb88320:0);}
 return (crc^0xffffffff)>>>0;
}
export function pngPreview(bytes:Uint8Array){
 const invalid=()=>Error('Invalid or unsupported PNG.');
 if(bytes.length>LIMIT||bytes.length<45||!signature.every((v,i)=>bytes[i]===v))throw invalid();
 const view=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength);
 let width=0,height=0,color=-1,offset=8,header=false,palette=false,transparency=false,data=false,dataEnded=false,ended=false,chunks=0;
 const kept:Uint8Array[]=[bytes.subarray(0,8)];
 while(offset<bytes.length){
  if(++chunks>1024||bytes.length-offset<12)throw invalid();
  const length=view.getUint32(offset),end=offset+12+length;
  if(end>bytes.length)throw invalid();
  const type=String.fromCharCode(...bytes.subarray(offset+4,offset+8)),p=offset+8;
  if(!/^[A-Za-z]{4}$/.test(type)||crc32(bytes,offset+4,end-4)!==view.getUint32(end-4))throw invalid();
  if(!header&&type!=='IHDR')throw invalid();
  if(data&&type!=='IDAT')dataEnded=true;
  switch(type){
   case 'IHDR':
    if(header||length!==13)throw invalid();
    width=view.getUint32(p);height=view.getUint32(p+4);color=bytes[p+9];
    if(!width||!height||width>4096||height>4096||width*height>PIXELS||bytes[p+8]!==8||![0,2,3,4,6].includes(color)||bytes[p+10]!==0||bytes[p+11]!==0||bytes[p+12]!==0)throw invalid();
    header=true;break;
   case 'PLTE':
    if(palette||data||transparency||[0,4].includes(color)||length<3||length>768||length%3!==0)throw invalid();
    palette=true;break;
   case 'tRNS':
    if(transparency||data||![0,2,3].includes(color)||(color===0&&length!==2)||(color===2&&length!==6)||(color===3&&(!palette||length<1||length>256)))throw invalid();
    transparency=true;break;
   case 'IDAT':
    if(dataEnded||(color===3&&!palette))throw invalid();
    data=true;break;
   case 'IEND':
    if(!data||length!==0||end!==bytes.length)throw invalid();
    ended=true;break;
   case 'acTL':case 'fcTL':case 'fdAT':throw invalid();
   default:
    // Unknown critical chunks are unsafe. Drop ancillary metadata before decoding,
    // including potentially compressed profiles or text.
    if(type[0]===type[0].toUpperCase())throw invalid();
  }
  if(['IHDR','PLTE','tRNS','IDAT','IEND'].includes(type))kept.push(bytes.subarray(offset,end));
  offset=end;
 }
 if(!ended)throw invalid();
 const sanitized=new Uint8Array(kept.reduce((n,a)=>n+a.length,0));let at=0;
 for(const part of kept){sanitized.set(part,at);at+=part.length;}
 return {uri:'data:image/png;base64,'+base64(sanitized),width,height};
}
export async function loadPng(b:Brain,o:Obj,c:Content){
 // Private media is deliberately gated until native cache/lifecycle acceptance.
 if(b.source.private||b.invalid||!b.source.readBytes||b.objects.get(o.id)?.revision!==o.revision||!current(b,o)||!o.content.includes(c)||!safePath(c.path)||c.media_type!=='image/png'||!['primary','attachment','cover'].includes(c.role))throw Error('Image preview unavailable.');
 const verified=await fullObject(b,o);
 if(b.invalid||!verified.content.some(f=>f.path===c.path&&f.role===c.role&&f.media_type===c.media_type))throw Error('Image preview unavailable.');
 const bytes=await b.source.readBytes('objects/'+o.id+'/'+c.path);
 if(b.invalid)throw Error('Image preview unavailable.');
 return pngPreview(bytes);
}
