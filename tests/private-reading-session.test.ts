import {test,expect} from 'bun:test';
import {demoSource} from '../src/brain/fixture';
import {openBrain,fullObject} from '../src/brain/model';
import {chapterPosition,readingKey} from '../src/brain/reading-position';
import {bindPrivateReading,privatePosition,savePrivatePosition,clearPrivatePosition} from '../src/brain/private-reading-session';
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
