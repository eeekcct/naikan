import {expect,test} from 'bun:test';
import {Buffer} from 'node:buffer';
import {jpegPreview,imageMediaType,exifOrientation,orientationSegment} from '../src/brain/media';
const jpeg=new Uint8Array(Buffer.from('/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAYEBQYFBAYGBQYHBwYIChAKCgkJChQODwwQFxQYGBcUFhYaHSUfGhsjHBYWICwgIyYnKSopGR8tMC0oMCUoKSj/2wBDAQcHBwoIChMKChMoGhYaKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCj/wAARCAADAAIDASIAAhEBAxEB/8QAFQABAQAAAAAAAAAAAAAAAAAAAAf/xAAUEAEAAAAAAAAAAAAAAAAAAAAA/8QAFQEBAQAAAAAAAAAAAAAAAAAABgj/xAAUEQEAAAAAAAAAAAAAAAAAAAAA/9oADAMBAAIRAxEAPwCdABykX//Z','base64'));
test('JPEG baseline preview strips APP metadata',()=>{
 const r=jpegPreview(jpeg);expect([r.width,r.height]).toEqual([2,3]);
 const sanitized=new Uint8Array(Buffer.from(r.uri.split(',')[1],'base64'));
 expect(sanitized[2]).toBe(255);expect(sanitized[3]).toBe(219);
 expect(jpegPreview(sanitized)).toEqual(r);
});
test('JPEG rejects progressive, oversized, truncated and concatenated data',()=>{
 const p=jpeg.findIndex((v,i)=>v===255&&jpeg[i+1]===192);
 const progressive=jpeg.slice();progressive[p+1]=194;
 const huge=jpeg.slice();huge[p+5]=255;huge[p+6]=255;
 for(const invalid of [progressive,huge,jpeg.slice(0,-1),new Uint8Array([...jpeg,...jpeg]),new Uint8Array(524289)])expect(()=>jpegPreview(invalid)).toThrow();
 expect(imageMediaType('image/svg+xml')).toBe(false);
});

test('EXIF orientation is normalized without retaining other metadata',()=>{
 const segment=orientationSegment(6);
 expect(exifOrientation(segment.subarray(4))).toBe(6);
 const input=new Uint8Array([...jpeg.subarray(0,2),...segment,...jpeg.subarray(2)]);
 const r=jpegPreview(input);expect([r.width,r.height]).toEqual([3,2]);
 const output=new Uint8Array(Buffer.from(r.uri.split(',')[1],'base64'));
 expect(Array.from(output.subarray(2,38))).toEqual(Array.from(segment));
 expect(jpegPreview(output)).toEqual(r);
 const bad=segment.slice();bad[29]=9;
 expect(exifOrientation(bad.subarray(4))).toBeUndefined();
 expect(exifOrientation(segment.subarray(4,15))).toBeUndefined();
 expect(()=>jpegPreview(new Uint8Array([...jpeg.subarray(0,2),...segment,...segment,...jpeg.subarray(2)]))).toThrow();
 const little=new Uint8Array([69,120,105,102,0,0,73,73,42,0,8,0,0,0,1,0,18,1,3,0,1,0,0,0,8,0,0,0,0,0,0,0]);
 expect(exifOrientation(little)).toBe(8);
});
