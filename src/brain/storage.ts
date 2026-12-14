import { decode, descriptor, exactBytes, verifyBytes, type Descriptor } from './index-cache';
import { dict, isId, list, parse, safePath, utf8, type Brain, type Dict, type Source } from './model';
import { sha256 } from './hash';

export const ROOTS='brain:object-roots-v1', CHAPTERS='brain:local-chapters-v1';
export const PARTS='brain:dataset-parts-v1', PAGING='brain:paging-v1';

export function objectPath(b:Pick<Brain,'roots'>, id:string, path:string) {
  if (!isId(id) || !safePath(path)) throw Error('Unsafe object path');
  return (b.roots?.get(id) ?? 'objects')+'/'+id+'/'+path;
}

export function rootsFor(m:Dict, ids:Set<string>, features:string[]) {
  const roots=new Map<string,string>();
  if (m.object_roots===undefined) return roots;
  const pairs=Object.entries(dict(m.object_roots));
  if (!pairs.length || !features.includes(ROOTS)) throw Error('Missing object roots declaration');
  for (const [id,root] of pairs) {
    if (!ids.has(id) || !isId(root) || ['objects','index'].includes(root)) throw Error('Invalid object root');
    const dir=root+'/'+id;
    for (const p of [m.maintenance,m.ingestion]) {
      if (typeof p==='string' && (p===root || p===dir || p.startsWith(dir+'/'))) throw Error('Object root conflict');
    }
    roots.set(id,root);
  }
  return roots;
}

function count(value:unknown) {
  if (typeof value!=='number'||!Number.isSafeInteger(value)||value<0) throw Error('Invalid page count');
  return value;
}
function reference(value:unknown) {
  const ref=dict(value);
  if (Object.keys(ref).length!==3) throw Error('Invalid page reference');
  return {...descriptor(ref),count:count(ref.count)};
}

// Resolve ordinary queries over a complete bounded snapshot. Catalogs are
// optional accelerators for this reader. Never expose a partial member map.
async function records(source:Source, root:unknown, kind:'members'|'parts') {
  const result:Dict[]=[];
  let pages=0,bytes=0;
  async function visit(value:unknown,prefix:string):Promise<number> {
    const ref=reference(value);
    if (++pages>64 || prefix.length>64 || (bytes+=ref.size)>4*1024*1024) throw Error('Page budget exceeded');
    const data=await exactBytes(source,'_pages/'+ref.sha256.slice(0,2)+'/'+ref.sha256+'.json');
    verifyBytes(data,ref);
    const page=parse(decode(data));
    if (page.kind!==kind || Object.keys(page).length!==2) throw Error('Invalid page kind or fields');
    let total=0;
    if (page.items!==undefined) {
      const rows=list(page.items);
      if (rows.length>128) throw Error('Page item limit exceeded');
      let last='';
      for (const row of rows) {
        if (kind==='members') {
          if (!isId(row.id) || row.id<=last || !sha256(utf8(row.id)).startsWith(prefix)) throw Error('Invalid member order or route');
          last=row.id;
        }
        total+=kind==='members'?1:count(row.rows);
        result.push(row);
      }
    } else if (kind==='members') {
      const branches=Object.entries(dict(page.children));
      if (!branches.length) throw Error('Empty member branch');
      for (const [digit,child] of branches) {
        if (digit.length!==1 || !/^[0-9a-f]$/.test(digit)) throw Error('Invalid member branch');
        total+=await visit(child,prefix+digit);
      }
    } else {
      const children=list(page.children);
      if (!children.length || children.length>64) throw Error('Invalid parts branch');
      for (const child of children) total+=await visit(child,prefix+'0');
    }
    if (total!==ref.count) throw Error('Page count mismatch');
    return total;
  }
  await visit(root,'');
  return result;
}

export async function readMembers(source:Source,m:Dict,features:string[]) {
  const descriptors=new Map<string,Descriptor>();
  if (!features.includes(PAGING) && m.pages===undefined) return descriptors;
  if (!features.includes(PAGING) || ['objects','tombstones','object_roots','index'].some(k=>Object.hasOwn(m,k))) throw Error('Invalid paged manifest');
  const pages=dict(m.pages);
  if (Object.keys(pages).length!==2) throw Error('Invalid page roots');
  reference(pages.catalogs);
  const roots:Dict=Object.create(null), retired:string[]=[];
  let bytes=0;
  for (const row of await records(source,pages.members,'members')) {
    if (!isId(row.id)) throw Error('Invalid member ID');
    if (row.retired===true && Object.keys(row).length===2) { retired.push(row.id); continue; }
    if (Object.keys(row).some(k=>!['id','size','sha256','root'].includes(k))) throw Error('Invalid member fields');
    const d=descriptor(row);
    if (descriptors.size>=64 || (bytes+=d.size)>8*1024*1024) throw Error('Paged Brain exceeds full reader budget (64 objects / 8 MiB)');
    descriptors.set(row.id,d);
    if (row.root!==undefined) roots[row.id]=row.root;
  }
  m.objects=[...descriptors.keys()];
  m.tombstones=retired;
  if (Object.keys(roots).length) m.object_roots=roots;
  return descriptors;
}

export async function restoreParts(source:Source,raw:Dict) {
  const data=dict(raw.data), remaining=list(raw.content);
  if ('parts' in data || 'path' in data) throw Error('Conflicting dataset bindings');
  const rows=await records(source,data.part_tree,'parts');
  const content=new Array<Dict>(remaining.length+rows.length);
  data.parts=rows.map(({position,...part})=>{
    const i=count(position);
    if (i>=content.length || content[i]) throw Error('Invalid CSV position');
    content[i]={role:'primary',path:part.path,media_type:'text/csv'};
    return part;
  });
  let cursor=0;
  for (let i=0;i<content.length;i++) if (!content[i]) content[i]=remaining[cursor++];
  raw.content=content;
  delete data.part_tree;
}
