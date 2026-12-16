import {documentModel, type Block, type Inline, renderedText} from '../core/reader-content';
import {canonical,current,fullObject,type Brain,type Obj} from './model';
import {mentions} from './entity-graph';
import {MENTIONS,MAX_MENTIONS,profile,record} from './graph-profiles';
import {decode,exactBytes} from './index-cache';
import {objectPath} from './storage';

function passage(blocks:Block[], target:string):string|undefined {
  const hit=(nodes:Inline[]):boolean=>nodes.some(n=>n.kind==='text'&&n.target===target ||
    (n.kind==='strong'||n.kind==='emphasis')&&hit(n.children));
  for(const block of blocks){
    if(block.kind==='table'){
      const [header,...rows]=block.rows;
      const row=rows.find(r=>r.some(hit));
      if(row)return row.map((cell,i)=>[renderedText(header[i]),renderedText(cell)].filter(Boolean).join('　')).join('\n');
    }else if(block.kind==='paragraph'||block.kind==='heading'){
      if(hit(block.inlines))return renderedText(block.inlines);
    }else if(block.kind==='quote'||block.kind==='list'){
      const found=passage(block.kind==='quote'?block.blocks:block.items.flat(),target);
      if(found)return found;
    }
  }
}

// Never guess from a repeated title. Load just one primary file on demand,
// and use only links the normal article reader can render and verify.
export async function excerpt(b:Brain,referrer:Obj,target:string,live:()=>boolean){
  if(b.invalid||referrer.status!=='active'||!current(b,referrer)||!live())return;
  const source=await fullObject(b,referrer);
  const anchors=profile(source.raw,MENTIONS)?.anchors;
  if(!Array.isArray(anchors)||anchors.length>MAX_MENTIONS||!live())return;
  const file=source.content.find(c=>c.role==='primary'&&['text/markdown','text/plain'].includes(c.media_type)
    &&anchors.some(a=>record(a)&&a.path===c.path&&typeof a.target==='string'&&canonical(b,a.target)?.id===target));
  if(!file)return;
  const bytes=await exactBytes(b.source,objectPath(b,source.id,file.path));
  if(b.invalid||!live())return;
  const spans=mentions(b,source,file.path,bytes,decode(bytes));
  if(!spans.some(s=>s.target===target))return;
  const result=documentModel(bytes,file.media_type==='text/markdown'?'markdown':'text',spans);
  if(result.status!=='ready')return;
  const snippet=passage(result.document.blocks,target);
  if(!snippet)return;
  const chars=Array.from(snippet);
  return chars.length>640?chars.slice(0,640).join('')+'…':snippet;
}
