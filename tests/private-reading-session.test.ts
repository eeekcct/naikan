import {test,expect} from 'bun:test';
import {demoSource} from '../src/brain/fixture';
import {openBrain,fullObject} from '../src/brain/model';
import {chapterPosition,readingKey} from '../src/brain/reading-position';
import {transferPositions,bindPrivateReading,privatePosition,savePrivatePosition,clearPrivatePosition} from '../src/brain/private-reading-session';
test('private position survives work navigation but not the source abort or a new Brain',async()=>{
 const source={...demoSource(),sessionOnly:true,reuseIndex:false},b=(await openBrain(source))!,work=await fullObject(b,b.objects.get('book')!),c=new AbortController();bindPrivateReading(b,c.signal);
 const p=chapterPosition(b,work,'first','one')!;expect(readingKey(b,work)).toBeNull();expect(savePrivatePosition(b,work,p)).toBe(true);expect(privatePosition(b,work)).toEqual(p);
 const copy=privatePosition(b,work)!;copy.chapter='other';expect(privatePosition(b,work)?.chapter).toBe('one');
 const next=(await openBrain(source))!;expect(privatePosition(next,work)).toBeNull();clearPrivatePosition(b,work);expect(privatePosition(b,work)).toBeNull();expect(savePrivatePosition(b,work,p)).toBe(true);c.abort();expect(privatePosition(b,work)).toBeNull();expect(savePrivatePosition(b,work,p)).toBe(false);
});

test('oversized session bookmark does not throw or replace the previous position',async()=>{const b=(await openBrain({...demoSource(),sessionOnly:true,reuseIndex:false}))!,work=await fullObject(b,b.objects.get('book')!),c=new AbortController();bindPrivateReading(b,c.signal);const p=chapterPosition(b,work,'first','one')!;expect(savePrivatePosition(b,work,p)).toBe(true);expect(savePrivatePosition(b,work,{...p,anchor:{path:'x'.repeat(3000),hash:'a'.repeat(16),occurrence:1}})).toBe(false);expect(privatePosition(b,work)).toEqual(p);c.abort();});

test('explicit paragraph survives opening a different position and both expire on close',async()=>{
 const b=(await openBrain({...demoSource(),sessionOnly:true,reuseIndex:false}))!;
 const work=await fullObject(b,b.objects.get('book')!),owner=new AbortController();
 bindPrivateReading(b,owner.signal);
 const p=chapterPosition(b,work,'first','one')!;
 const mark={...p,anchor:{path:'body.md',hash:'b'.repeat(16),occurrence:2}};
 expect(savePrivatePosition(b,work,mark,true)).toBe(true);
 expect(savePrivatePosition(b,work,p)).toBe(true);
 expect(privatePosition(b,work,true)).toEqual(mark);
 expect(privatePosition(b,work)).toEqual(p);
 owner.abort();
 expect(privatePosition(b,work,true)).toBeNull();
});

test('refresh carries both positions only when the repository and both document hashes match',async()=>{
 const source={...demoSource(),identity:'repo-42',sessionOnly:true,reuseIndex:false};
 const before=(await openBrain(source))!,work=await fullObject(before,before.objects.get('book')!);
 const pos=chapterPosition(before,work,'first','one')!;
 const descriptor={metadata:{},size:1,sha256:'1'.repeat(64)};
 const owner=new AbortController();
 bindPrivateReading(before,owner.signal);
 expect(savePrivatePosition(before,work,pos)).toBe(true);
 expect(savePrivatePosition(before,work,pos,true)).toBe(true);
 const index=new Map([[work.id,descriptor],[pos.object,descriptor]]);
 const old=Object.assign(before,{index});
 for(const variant of ['same','changed','other','missing']){
   const next=Object.assign((await openBrain({...source,identity:variant==='other'?'repo-43':source.identity}))!,{index:new Map(index)});
   if(variant==='changed')next.index.set(pos.object,{...descriptor,sha256:'2'.repeat(64)});
   if(variant==='missing')next.index.delete(work.id);
   const controller=new AbortController();
   bindPrivateReading(next,controller.signal);
   transferPositions(old,next);
   for(const mark of [true,false])expect(privatePosition(next,work,mark)).toEqual(variant==='same'?pos:null);
   controller.abort();
   expect(privatePosition(next,work,true)).toBeNull();
   expect(privatePosition(old,work,true)).toEqual(pos);
 }
 owner.abort();
});
