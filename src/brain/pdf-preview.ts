import {objectPath} from './storage';
import {current,fullObject,safePath,type Brain,type Obj,type Content} from './model';
export const PDF_LIMIT=512*1024;
export function validatePdf(bytes:Uint8Array){
 if(bytes.length<16||bytes.length>PDF_LIMIT)throw Error('PDF unavailable or too large.');
 const header=String.fromCharCode(...bytes.subarray(0,8));
 if(!/^%PDF-(?:1\.[0-7]|2\.0)$/.test(header))throw Error('Invalid PDF header.');
 const tail=String.fromCharCode(...bytes.subarray(Math.max(0,bytes.length-1024)));
 if(!/%%EOF[\t\r\n\f ]*$/.test(tail))throw Error('Invalid PDF ending.');
 return bytes;
}
export async function loadPdf(b:Brain,o:Obj,c:Content){
 if(b.invalid||b.source.sessionOnly||!b.source.readBytes||!b.objects.has(o.id)||b.objects.get(o.id)?.revision!==o.revision||!current(b,o)||!o.content.includes(c)||!safePath(c.path)||c.media_type!=='application/pdf'||!['primary','attachment'].includes(c.role))throw Error('PDF preview unavailable.');
 const verified=await fullObject(b,o);if(b.invalid||!verified.content.some(f=>f.path===c.path&&f.role===c.role&&f.media_type===c.media_type))throw Error('PDF preview unavailable.');
 const bytes=await b.source.readBytes(objectPath(b,o.id,c.path));if(b.invalid)throw Error('PDF preview unavailable.');return validatePdf(bytes);
}
export function pdfBase64(bytes:Uint8Array){
 const chars='ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/',parts:string[]=[];
 for(let i=0;i<bytes.length;i+=3){const n=(bytes[i]<<16)|((bytes[i+1]??0)<<8)|(bytes[i+2]??0);parts.push(chars[(n>>>18)&63]+chars[(n>>>12)&63]+(i+1<bytes.length?chars[(n>>>6)&63]:'=')+(i+2<bytes.length?chars[n&63]:'='));}
 return parts.join('');
}
