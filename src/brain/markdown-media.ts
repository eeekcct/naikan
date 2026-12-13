import {imageMediaType} from './media';
import {safePath,type Content,type Obj} from './model';
import type {Inline} from '../core/reader-content';
// Paths are resolved within the object's own directory. No URL decoding,
// remote requests, absolute paths, query strings or fragment interpretation.
export function markdownImage(o:Obj,document:Content,href:string):Content|undefined{
 if(document.media_type!=='text/markdown'||!o.content.includes(document)||!safePath(document.path)||!href||href.length>512||/^[/\\]|[\\:%?#\u0000-\u001f\u007f]/.test(href))return undefined;
 const parts=document.path.split('/').slice(0,-1);
 for(const p of href.split('/')){
  if(p==='.')continue;
  if(p==='..'){if(!parts.length)return undefined;parts.pop();continue;}
  if(!p)return undefined;
  parts.push(p);
 }
 const path=parts.join('/');
 if(!safePath(path))return undefined;
 return o.content.find(c=>c.path===path&&imageMediaType(c.media_type)&&['primary','attachment','cover'].includes(c.role));
}
export function paragraphImages(o:Obj,document:Content,inlines:Inline[]){
 const result:{file:Content;alt:string}[]=[],seen=new Set<string>(),stack=[...inlines].reverse();
 while(stack.length&&result.length<20){
  const i=stack.pop()!;
  if(i.kind==='image'){
   const file=markdownImage(o,document,i.href);
   if(file&&!seen.has(file.path)){seen.add(file.path);result.push({file,alt:i.alt});}
  }else if('children' in i){for(let j=i.children.length-1;j>=0;j--)stack.push(i.children[j]);}
 }
 return result;
}
