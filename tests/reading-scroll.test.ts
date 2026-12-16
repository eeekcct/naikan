import {fraction,scrollProgress,pageSwipe,pageAt} from '../src/brain/reader-progress';
import {expect,test} from 'bun:test';
import {visibleParagraph} from '../src/brain/reading-scroll';
test('select a visible paragraph rather than an offscreen one',()=>{
 const p=[{index:0,y:0,height:80},{index:1,y:100,height:140},{index:2,y:260,height:50}];
 expect(visibleParagraph(p,90,200)).toBe(1);expect(visibleParagraph(p,250,100)).toBe(2);expect(visibleParagraph(p,400,100)).toBeUndefined();expect(visibleParagraph(p,0,0)).toBeUndefined();expect(visibleParagraph(p,NaN,100)).toBeUndefined();
});

test('reading progress clamps overscroll and maps both ends to real pages',()=>{
 expect(scrollProgress(0,0,0)).toBe(0);
 expect(scrollProgress(0,320,660)).toBe(1);
 expect(scrollProgress(-15,1260,660)).toBe(0);
 expect(scrollProgress(300,1260,660)).toBe(.5);
 expect(scrollProgress(640,1260,660)).toBe(1);
 expect(pageAt(1,1)).toBe(0);
 expect(pageAt(-.1,32)).toBe(0);
 expect(pageAt(1.1,32)).toBe(31);
 for(let i=0;i<32;i++)expect(pageAt(fraction(i,31),32)).toBe(i);
});
test('vertical reading turns with deliberate horizontal swipes only',()=>{
 expect(pageSwipe(6,2)).toBe(0);
 expect(pageSwipe(42,64)).toBe(0);
 expect(pageSwipe(72,4)).toBe(1);
 expect(pageSwipe(-72,4)).toBe(-1);
});
