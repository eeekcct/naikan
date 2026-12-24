import {sha256} from './hash';
import {objectPath} from './storage';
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
// Baseline, single-scan JPEG only. Metadata is removed before native decoding.
// Reject other frame types, multiple images/scans and unsupported coding modes.
// Read only the IFD0 orientation tag, never follow thumbnail/GPS/Exif offsets.
export function exifOrientation(bytes:Uint8Array):number|undefined{
 if(bytes.length<14||![69,120,105,102,0,0].every((x,i)=>bytes[i]===x))return;
 const d=new DataView(bytes.buffer,bytes.byteOffset+6,bytes.length-6),little=d.getUint16(0)===0x4949;
 if(!little&&d.getUint16(0)!==0x4d4d||d.getUint16(2,little)!==42)return;
 const offset=d.getUint32(4,little);
 if(offset<8||offset>d.byteLength-2)return;
 const count=d.getUint16(offset,little);
 if(count>512||offset+2+count*12+4>d.byteLength)return;
 let value:number|undefined;
 for(let i=0;i<count;i++){
  const at=offset+2+i*12;
  if(d.getUint16(at,little)!==0x112)continue;
  if(value!==undefined||d.getUint16(at+2,little)!==3||d.getUint32(at+4,little)!==1)return;
  value=d.getUint16(at+8,little);
  if(value<1||value>8)return;
 }
 return value;
}
// Construct a new minimal APP1 segment; none of the original metadata survives.
export function orientationSegment(value:number){
 if(!Number.isInteger(value)||value<1||value>8)throw Error('Invalid EXIF orientation');
 return new Uint8Array([255,225,0,34,69,120,105,102,0,0,77,77,0,42,0,0,0,8,0,1,1,18,0,3,0,0,0,1,0,value,0,0,0,0,0,0]);
}

export function jpegPreview(bytes:Uint8Array){
 const invalid=()=>Error('Invalid or unsupported JPEG.');
 if(bytes.length<12||bytes.length>LIMIT||bytes[0]!==255||bytes[1]!==216)throw invalid();
 const view=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength);
 const parts:Uint8Array[]=[bytes.subarray(0,2)];
 let at=2,width=0,height=0,components=0,segments=0,orientation:number|undefined,seenExif=false;
 const ids=new Set<number>();
 while(at<bytes.length){
  const start=at;
  if(++segments>1024||bytes[at++]!==255)throw invalid();
  while(bytes[at]===255)at++;
  const marker=bytes[at++];
  if(at+2>bytes.length)throw invalid();
  const len=view.getUint16(at),p=at+2,end=at+len;
  if(len<2||end>bytes.length)throw invalid();
  if(marker===0xc0){
   if(width||len<11||bytes[p]!==8)throw invalid();
   height=view.getUint16(p+1);width=view.getUint16(p+3);components=bytes[p+5];
   if(!width||!height||width>4096||height>4096||width*height>PIXELS||![1,3].includes(components)||len!==8+3*components)throw invalid();
   for(let i=0;i<components;i++){
    const id=bytes[p+6+3*i],sampling=bytes[p+7+3*i],q=bytes[p+8+3*i];
    if(ids.has(id)||![1,2,3,4].includes(sampling>>>4)||![1,2,3,4].includes(sampling&15)||q>3)throw invalid();
    ids.add(id);
   }
  }else if(marker===0xda){
   if(!width||len!==6+2*components||bytes[p]!==components)throw invalid();
   const scan=new Set<number>();
   for(let i=0;i<components;i++){
    const id=bytes[p+1+2*i],tables=bytes[p+2+2*i];
    if(!ids.has(id)||scan.has(id)||(tables>>>4)>3||(tables&15)>3)throw invalid();
    scan.add(id);
   }
   if(bytes[end-3]!==0||bytes[end-2]!==63||bytes[end-1]!==0)throw invalid();
   let i=end;
   while(i<bytes.length){
    if(bytes[i++]!==255)continue;
    while(bytes[i]===255)i++;
    const m=bytes[i++];
    if(m===0||m>=0xd0&&m<=0xd7)continue;
    if(m!==0xd9||i!==bytes.length||i<=end+2)throw invalid();
    parts.push(bytes.subarray(start,i));
    if(orientation!==undefined&&orientation!==1)parts.splice(1,0,orientationSegment(orientation));
    const result=new Uint8Array(parts.reduce((n,v)=>n+v.length,0));let pos=0;
    for(const part of parts){result.set(part,pos);pos+=part.length;}
    return {uri:'data:image/jpeg;base64,'+base64(result),width:orientation!==undefined&&orientation>=5?height:width,height:orientation!==undefined&&orientation>=5?width:height};
   }
   throw invalid();
  }else if(marker===0xc4||marker===0xdb||marker===0xdd){
   if(marker===0xdd&&len!==4)throw invalid();
  }else if(marker>=0xe0&&marker<=0xef||marker===0xfe){
   // Reject Adobe color transforms rather than silently misrepresent CMYK/RGB.
   if(marker===0xee)throw invalid();
   if(marker===0xe1&&end-p>=6&&[69,120,105,102,0,0].every((x,i)=>bytes[p+i]===x)){
    if(seenExif)throw invalid();seenExif=true;orientation=exifOrientation(bytes.subarray(p,end));
   }
   at=end;continue;
  }else throw invalid();
  parts.push(bytes.subarray(start,end));at=end;
 }
 throw invalid();
}
export const imageMediaType=(type:string)=>type==='image/png'||type==='image/jpeg';
export const isPreviewImage=(c:Content)=>imageMediaType(c.media_type)&&['primary','attachment','cover'].includes(c.role);
export function canPreviewImage(b:Brain){return !b.invalid&&!!b.source.readBytes&&(!b.source.sessionOnly||!!b.source.mediaSession&&!b.source.mediaSession.aborted);}
export async function loadImage(b:Brain,o:Obj,c:Content,expectedHash?:string){
 // Recheck the session after every asynchronous read.
 if(!canPreviewImage(b)||!b.source.readBytes||b.objects.get(o.id)?.revision!==o.revision||!current(b,o)||!o.content.includes(c)||!safePath(c.path)||!isPreviewImage(c))throw Error('Image preview unavailable.');
 const verified=await fullObject(b,o);
 if(!canPreviewImage(b)||!verified.content.some(f=>f.path===c.path&&f.role===c.role&&f.media_type===c.media_type))throw Error('Image preview unavailable.');
 const bytes=await b.source.readBytes(objectPath(b,o.id,c.path));
 if(!canPreviewImage(b)||bytes.length>LIMIT||(expectedHash!==undefined&&sha256(bytes)!==expectedHash))throw Error('Image preview unavailable.');
 return c.media_type==='image/png'?pngPreview(bytes):jpegPreview(bytes);
}

export async function loadPng(b:Brain,o:Obj,c:Content){if(c.media_type!=='image/png')throw Error('Image preview unavailable.');return loadImage(b,o,c);}
