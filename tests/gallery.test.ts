import {expect,test} from 'bun:test';
import {demoSource} from '../src/brain/fixture';
import {openBrain} from '../src/brain/model';
import {galleryEntries} from '../src/brain/gallery';
test('gallery only selects declared supported images of selected current objects',async()=>{
 const b=(await openBrain(demoSource()))!,a=b.objects.get('guide')!,book=b.objects.get('book')!;
 a.content.push({role:'attachment',path:'a.png',media_type:'image/png'},{role:'attachment',path:'photo.jpg',media_type:'image/jpeg'},{role:'attachment',path:'b.svg',media_type:'image/svg+xml'},{role:'unknown',path:'c.png',media_type:'image/png'});
 book.content.push({role:'cover',path:'cover.png',media_type:'image/png'});
 expect(galleryEntries(b,[a,a]).entries.map(e=>e.file.path)).toEqual(['a.png','photo.jpg']);
 expect(galleryEntries(b,[book,a]).entries.map(e=>e.file.path)).toEqual(['cover.png','a.png','photo.jpg']);
 expect(galleryEntries(b,[{...a,revision:a.revision+1}]).entries).toEqual([]);
 b.invalid=true;expect(galleryEntries(b,[a,book]).entries).toEqual([]);
});
