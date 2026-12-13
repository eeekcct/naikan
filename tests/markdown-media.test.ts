import {expect,test} from 'bun:test';
import {demoSource} from '../src/brain/fixture';
import {openBrain} from '../src/brain/model';
import {markdownImage,paragraphImages} from '../src/brain/markdown-media';
test('resolve only exact declared same-object image paths',async()=>{
 const b=(await openBrain(demoSource()))!,o=b.objects.get('guide')!;
 const doc={role:'primary',path:'chapters/body.md',media_type:'text/markdown'},pic={role:'attachment',path:'images/pic.png',media_type:'image/png'};
 const jpeg={role:'attachment',path:'images/pic.jpg',media_type:'image/jpeg'};
 o.content=[doc,pic,jpeg];
 expect(markdownImage(o,doc,'../images/pic.jpg')).toBe(jpeg);
 expect(markdownImage(o,doc,'../images/pic.png')).toBe(pic);
 for(const href of ['../../images/pic.png','/images/pic.png','https://example.org/pic.png','//example.org/pic.png','../images/pic.png?x=1','../images/pic.png#x','../images/%70ic.png','..\\images\\pic.png','../missing.png'])expect(markdownImage(o,doc,href)).toBeUndefined();
 expect(markdownImage(o,{...doc},'../images/pic.png')).toBeUndefined();
 expect(paragraphImages(o,doc,[{kind:'image',href:'../images/pic.png',alt:'Photo'},{kind:'strong',children:[{kind:'image',href:'../images/pic.png',alt:'Duplicate'}]}])).toEqual([{file:pic,alt:'Photo'}]);
});
