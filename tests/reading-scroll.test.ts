import {expect,test} from 'bun:test';
import {visibleParagraph} from '../src/brain/reading-scroll';
test('select a visible paragraph rather than an offscreen one',()=>{
 const p=[{index:0,y:0,height:80},{index:1,y:100,height:140},{index:2,y:260,height:50}];
 expect(visibleParagraph(p,90,200)).toBe(1);expect(visibleParagraph(p,250,100)).toBe(2);expect(visibleParagraph(p,400,100)).toBeUndefined();expect(visibleParagraph(p,0,0)).toBeUndefined();expect(visibleParagraph(p,NaN,100)).toBeUndefined();
});
