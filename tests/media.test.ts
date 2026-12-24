import {expect,test} from 'bun:test';
import {Buffer} from 'node:buffer';
import {fixture} from '../src/brain/fixture';
import {openBrain,utf8,type Source} from '../src/brain/model';
import {sha256} from '../src/brain/hash';
import {loadImage,loadPng,pngPreview} from '../src/brain/media';

const plain='iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGP4z8DwHwAFAAH/iZk9HQAAAABJRU5ErkJggg==';
const tagged='iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAAA3RFWHR4AHlF2/MoAAAADUlEQVR4nGP4z8DwHwAFAAH/iZk9HQAAAABJRU5ErkJggg==';
const animated='iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAACGFjVEwAAAABAAAAALQt6aAAAAANSURBVHicY/jPwPAfAAUAAf+JmT0dAAAAAElFTkSuQmCC';
const huge='iVBORw0KGgoAAAANSUhEUgAAEAAAABAACAYAAADyoyQXAAAADUlEQVR4nGP4z8DwHwAFAAH/iZk9HQAAAABJRU5ErkJggg==';
const bytes=(s:string)=>new Uint8Array(Buffer.from(s,'base64'));
test('static PNG preview strips ancillary metadata',()=>{
 expect(pngPreview(bytes(plain))).toEqual({uri:'data:image/png;base64,'+plain,width:1,height:1});
 expect(pngPreview(bytes(tagged)).uri).toBe('data:image/png;base64,'+plain);
});
test('reject animated, oversized, corrupt, truncated and trailing bytes',()=>{
 const bad=bytes(plain);bad[30]^=1;
 for(const data of [bytes(animated),bytes(huge),bad,bytes(plain).slice(0,-1),new Uint8Array([...bytes(plain),0]),new Uint8Array(524289),utf8('<svg/>')])expect(()=>pngPreview(data)).toThrow();
});
async function library(isPrivate=false){
 const p='objects/guide/object.json',obj=JSON.parse(fixture[p]);
 obj.content.push({role:'attachment',path:'pic.png',media_type:'image/png'});
 const files:Record<string,string>={...fixture,[p]:JSON.stringify(obj)},reads:string[]=[];
 const source:Source={key:'test',label:'test',sessionOnly:isPrivate,paths:Object.keys(files),async read(path){return files[path];},async readBytes(path){reads.push(path);return bytes(plain);}};
 const b=(await openBrain(source))!,o=b.objects.get('guide')!,c=o.content[1];
 return {b,o,c,reads};
}
test('read only declared image after explicit request',async()=>{
 const {b,o,c,reads}=await library();
 expect(reads).toEqual([]);
 await expect(loadPng(b,o,{...c})).rejects.toThrow();
 expect(reads).toEqual([]);
 expect((await loadPng(b,o,c)).width).toBe(1);
 expect(reads).toEqual(['objects/guide/pic.png']);
 b.invalid=true;
 await expect(loadPng(b,o,c)).rejects.toThrow();
 expect(reads.length).toBe(1);
});
test('session-only source without a live media session never reads image bytes',async()=>{
 const {b,o,c,reads}=await library(true);
 await expect(loadPng(b,o,c)).rejects.toThrow();
 expect(reads).toEqual([]);
});

test('repository preview is only available during the live session',async()=>{
 const {b,o,c,reads}=await library(true);const session=new AbortController();b.source.mediaSession=session.signal;
 expect((await loadPng(b,o,c)).width).toBe(1);
 session.abort();await expect(loadPng(b,o,c)).rejects.toThrow();expect(reads.length).toBe(1);
});
test('private session closing during byte read discards the result',async()=>{
 const {b,o,c}=await library(true);const session=new AbortController();b.source.mediaSession=session.signal;
 const read=b.source.readBytes!;b.source.readBytes=async path=>{const v=await read(path);session.abort();return v;};
 await expect(loadPng(b,o,c)).rejects.toThrow();
});
test('a drawing pin checks original bytes before stripping image metadata',async()=>{
 const {b,o,c}=await library();
 b.source.readBytes=async()=>bytes(tagged);
 expect((await loadImage(b,o,c,sha256(bytes(tagged)))).width).toBe(1);
 await expect(loadImage(b,o,c,sha256(bytes(plain)))).rejects.toThrow();
 const blocked=await library(true);
 await expect(loadImage(blocked.b,blocked.o,blocked.c,sha256(bytes(plain)))).rejects.toThrow();
 expect(blocked.reads).toEqual([]);
});
