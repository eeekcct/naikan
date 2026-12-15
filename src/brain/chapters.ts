import { decode, descriptor, exactBytes, verifyBytes } from './index-cache';
import { current, fullObject, isId, list, str, type Brain, type Dict, type Obj } from './model';
import { objectPath } from './storage';

export function workLabels(tags:string[]) {
  const sources:string[]=[], leads:string[]=[], other:string[]=[];
  for (const tag of tags) {
    const i=tag.indexOf(':'), value=tag.slice(i+1), key=tag.slice(0,i);
    if (i>0 && value && value===value.trim() && (key==='source-work'||key==='lead')) {
      (key==='lead'?leads:sources).push(value);
    } else other.push(tag);
  }
  return {sources,leads,other};
}

function ranges(work:Obj) {
  const files=new Map<string,{size:number;sha256:string;spans:Map<number,number>}>();
  for (const c of list(work.raw.content??[])) {
    if (c.role==='chapter') {
      if (!str(c.media_type).startsWith('text/')) throw Error('Invalid chapter media');
      files.set(str(c.path),{...descriptor(c),spans:new Map()});
    }
  }
  const editions=new Set<string>();
  for (const edition of list(work.data.editions)) {
    if (!isId(edition.id)||editions.has(edition.id)) throw Error('Invalid edition ID');
    editions.add(edition.id);
    const ids=new Set<string>();
    for (const ch of list(edition.chapters)) {
      if (!isId(ch.id)||ids.has(ch.id)) throw Error('Invalid chapter ID');
      ids.add(ch.id);
      if (isId(ch.object) && !('path' in ch || 'offset' in ch || 'length' in ch)) continue;
      const f=files.get(str(ch.path)), start=ch.offset, len=ch.length;
      if ('object' in ch || !f || typeof start!=='number' || typeof len!=='number' ||
          !Number.isSafeInteger(start)||!Number.isSafeInteger(len)||start<0||len<1||start+len>f.size ||
          (f.spans.has(start) && f.spans.get(start)!==len)) throw Error('Invalid chapter range');
      f.spans.set(start,len);
    }
  }
  for (const f of files.values()) {
    let end=0;
    for (const [start,len] of [...f.spans].sort(([a],[b])=>a-b)) {
      if (start!==end) throw Error('Gap or overlap in chapters');
      end+=len;
    }
    if (end!==f.size) throw Error('Incomplete chapter coverage');
  }
  return files;
}

export function checkChapters(o:Obj,enabled:boolean) {
  const declared=o.content.some(c=>c.role==='chapter');
  if (declared && (o.type!=='work'||!enabled)) throw Error('Undeclared local chapters');
  if (o.type==='work' && (declared || o.data.editions!==undefined)) ranges(o);
}

export async function readChapter(b:Brain,work:Obj,edition:string,id:string) {
  const o=await fullObject(b,work);
  if (b.invalid || o.type!=='work' || !current(b,o)) throw Error('Chapter unavailable');
  const ch=list(list(o.data.editions).find(e=>e.id===edition)?.chapters).find(c=>c.id===id);
  if (!ch) throw Error('Unknown chapter');
  const path=str(ch.path), file=ranges(o).get(path);
  if (!file) throw Error('Unknown chapter file');
  const bytes=await exactBytes(b.source,objectPath(b,o.id,path));
  if (b.invalid) throw Error('Snapshot index invalid');
  verifyBytes(bytes,file);
  let result:string|undefined;
  for (const [start,len] of file.spans) {
    const body=decode(bytes.subarray(start,start+len));
    if (ch.offset===start) result=body;
  }
  if (result===undefined) throw Error('Chapter unavailable');
  return result;
}

export function chapterTexts(o:Obj,ch:Dict) {
  return o.content.filter(c=>(ch.path===undefined?c.role==='primary':c.role==='chapter'&&c.path===ch.path)
    && ['text/markdown','text/plain'].includes(c.media_type));
}

// Some editions already number their chapters, including Japanese episode titles.
export function verticalTitle(title: string, number: number, japanese: boolean) {
  if (/^\s*(?:第\s*[0-9〇零一二三四五六七八九十百千万]+\s*[章話節部巻回編]|chapter\s+(?:\d+|[ivxlcdm]+)\b)/iu.test(title.normalize('NFKC'))) return title;
  return (japanese ? '第' + number + '章' : 'Chapter ' + number) + '　' + title;
}
