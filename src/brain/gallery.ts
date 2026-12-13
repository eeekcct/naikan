import {imageMediaType} from './media';
import {current,type Brain,type Obj,type Content} from './model';
export type GalleryEntry={object:Obj;file:Content};
export const GALLERY_LIMIT=10000;
export function galleryEntries(b:Brain,items:Obj[]){
 const entries:GalleryEntry[]=[];
 const seen=new Set<string>();
 if(b.invalid)return {entries,limited:false};
 for(const o of items){
  if(seen.has(o.id)||b.objects.get(o.id)?.revision!==o.revision||!current(b,o))continue;
  seen.add(o.id);
  for(const file of o.content){
   if(!imageMediaType(file.media_type)||!['primary','attachment','cover'].includes(file.role))continue;
   if(entries.length===GALLERY_LIMIT)return {entries,limited:true};
   entries.push({object:o,file});
  }
 }
 return {entries,limited:false};
}
