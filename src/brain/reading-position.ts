import {chapterTexts} from './chapters';
import {canonical,current,dict,isId,list,safePath,utf8,type Brain,type Obj} from './model';
import {sha256} from './hash';
import type {DocumentModel,ParagraphAnchor} from '../core/reader-content';
export type Position={version:1;edition:string;chapter:string;object:string;revision:number;anchor?:ParagraphAnchor&{path:string;heading?:string}};
export function readingKey(b:Brain,o:Obj):string|null{
 if(!b.source.identity||b.source.sessionOnly)return null;
 return 'naikan.reading.'+sha256(utf8(JSON.stringify([b.source.identity,b.id,o.id])));
}
export function decodePosition(raw:string|null):Position|null{
 if(raw===null)return null;
 if(utf8(raw).length>2048)throw Error('Saved position exceeds limit');
 const p=dict(JSON.parse(raw));
 if(p.version!==1||!isId(p.edition)||!isId(p.chapter)||!isId(p.object)||typeof p.revision!=='number'||!Number.isSafeInteger(p.revision)||p.revision<1)throw Error('Invalid saved position');
 const result:Position={version:1,edition:p.edition,chapter:p.chapter,object:p.object,revision:p.revision};
 if(p.anchor!==undefined){const a=dict(p.anchor);if(typeof a.hash!=='string'||a.hash.length!==16||!/^[a-f0-9]{16}$/.test(a.hash)||typeof a.occurrence!=='number'||!Number.isSafeInteger(a.occurrence)||a.occurrence<1||typeof a.path!=='string'||!safePath(a.path)||(a.heading!==undefined&&(typeof a.heading!=='string'||a.heading.length>128)))throw Error('Invalid saved paragraph');result.anchor={hash:a.hash,occurrence:a.occurrence,path:a.path,...(typeof a.heading==='string'?{heading:a.heading}:{})};}
 return result;
}
export function chapterPosition(b:Brain,o:Obj,editionId:string,chapterId:string):Position|null{
 if(b.invalid||o.type!=='work'||!current(b,o))return null;
 const editions=list(o.data.editions).filter(e=>e.id===editionId);
 if(editions.length!==1)return null;
 const chapters=list(editions[0].chapters).filter(c=>c.id===chapterId);
 if(chapters.length!==1)return null;
 const c=chapters[0];
 const target=typeof c.path==='string'?o:isId(c.object)?canonical(b,c.object):undefined;
 if(!target||!current(b,target)||!chapterTexts(target,c).length)return null;
 return {version:1,edition:editionId,chapter:chapterId,object:target.id,revision:target.revision};
}
export function resolvePosition(b:Brain,o:Obj,p:Position){
 const target=chapterPosition(b,o,p.edition,p.chapter);
 if(!target)return {kind:'unavailable'} as const;
 const ch=list(list(o.data.editions).find(e=>e.id===p.edition)?.chapters).find(c=>c.id===p.chapter)!;
 if(target.object!==p.object) {
  if(ch.path!==undefined && b.tombstones.has(p.object))return {kind:'changed',position:target} as const;
  return {kind:'unavailable'} as const;
 }
 if(target.revision!==p.revision)return {kind:'changed',position:target} as const;
 const primary=chapterTexts(ch.path!==undefined?o:b.objects.get(p.object)!,ch);
 if(p.anchor&&(primary.length!==1||primary[0].path!==p.anchor.path))return {kind:'changed',position:target} as const;
 return {kind:'ready',position:p} as const;
}
// Only top-level paragraphs can serve as section entry points. Nested blocks
// remain intact. The earlier text is always available to the reader.
export function paragraphChoices(doc:DocumentModel){return doc.blocks.flatMap((block,index)=>block.kind==='paragraph'?[{index,paragraph:doc.paragraphs[block.paragraphIndex]}]:[]);}
export function findParagraph(doc:DocumentModel,anchor:NonNullable<Position['anchor']>){
 const matches=paragraphChoices(doc).filter(({paragraph:p})=>p.anchor.hash===anchor.hash&&p.anchor.occurrence===anchor.occurrence&&(anchor.heading===undefined||anchor.heading===p.headingId));
 return matches.length===1?matches[0].index:undefined;
}

// An unreadable chapter must never replace the last usable resume point.
// Each opening owns its own set, including repeated visits to the same chapter.
export function chapterArrival(position:Position){
 const loaded=new Set<string>();
 return (candidate:Position,path:string,total:number)=>{
   if(candidate!==position||loaded.has(path)||loaded.size>=total)return false;
   loaded.add(path);
   return loaded.size===total;
 };
}
