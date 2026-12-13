import {test,expect} from 'bun:test';
import {demoSource} from '../src/brain/fixture';
import {openBrain,fullObject} from '../src/brain/model';
import {chapterPosition,readingKey} from '../src/brain/reading-position';
import {bindPrivateReading,privatePosition,savePrivatePosition,clearPrivatePosition} from '../src/brain/private-reading-session';
test('private position survives work navigation but not the source abort or a new Brain',async()=>{
 const source={...demoSource(),private:true,reuseIndex:false},b=(await openBrain(source))!,work=await fullObject(b,b.objects.get('book')!),c=new AbortController();bindPrivateReading(b,c.signal);
 const p=chapterPosition(b,work,'first','one')!;expect(readingKey(b,work)).toBeNull();expect(savePrivatePosition(b,work,p)).toBe(true);expect(privatePosition(b,work)).toEqual(p);
 const copy=privatePosition(b,work)!;copy.chapter='other';expect(privatePosition(b,work)?.chapter).toBe('one');
 const next=(await openBrain(source))!;expect(privatePosition(next,work)).toBeNull();clearPrivatePosition(b,work);expect(privatePosition(b,work)).toBeNull();expect(savePrivatePosition(b,work,p)).toBe(true);c.abort();expect(privatePosition(b,work)).toBeNull();expect(savePrivatePosition(b,work,p)).toBe(false);
});
