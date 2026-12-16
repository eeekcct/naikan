import {current,fullObject,verifiedObject,type Brain,type Obj} from './model';
import {EVENT,profile} from './graph-profiles';
import {exactBytes} from './index-cache';

export class UsageBudgetError extends Error {}
const LIMIT=512*1024;
const RESERVE=8; // Keep the remaining session usable for navigation.
type Slice={item:Obj;start:number;size:number};
type Pack={path:string;size:number;slices:Slice[]};

function budget(b:Brain,cost:number){
  const d=b.source.diagnostics?.();
  if(d&&cost+RESERVE>d.requestLimit-d.requests)throw new UsageBudgetError('Insufficient request budget');
}

// The layout is derived entirely from the verified snapshot, never from an
// untrusted list in the pack. Each slice is an exact canonical object.json.
function plan(b:Brain,wanted:Set<string>){
  const packs:Pack[]=[];
  let part=-1,size=0,pack:Pack|undefined;
  for(const id of [...b.objects.keys()].sort()){
    const item=b.objects.get(id)!;
    if(item.status!=='active'||item.type!=='record')continue;
    const kind=profile(item.raw,EVENT)?.kind;
    if((kind!=='run'&&kind!=='use')||!item.relations.some(r=>r.type==='brain:instrument'))continue;
    const bytes=b.index!.get(id)!.size;
    if(part<0||size+bytes>LIMIT){part++;size=0;pack=undefined;}
    if(wanted.delete(id)){
      if(!pack){
        pack={path:'usage-packs/'+String(part).padStart(5,'0')+'.pack',size:0,slices:[]};
        packs.push(pack);
      }
      pack.slices.push({item,start:size,size:bytes});
    }
    size+=bytes;
    if(pack)pack.size=size;
  }
  if(wanted.size)throw Error('Incomplete usage coverage');
  return packs;
}

export async function* evidence(b:Brain,items:Obj[],live:()=>boolean){
  const check=()=>{if(!live()||b.invalid)throw Error('Unavailable snapshot');};
  check();
  const ids=new Set<string>();
  for(const item of items){
    const obj=b.objects.get(item.id);
    if(!obj||obj.revision!==item.revision||obj.status!=='active'||!current(b,obj)||ids.has(item.id))
      throw Error('Invalid usage selection');
    ids.add(item.id);
  }
  if(b.usagePacks&&b.index&&items.length){
    const packs=plan(b,ids);
    budget(b,1+packs.length);
    for(const pack of packs){
      check();
      budget(b,pack===packs[0]?2:1);
      const bytes=await exactBytes(b.source,pack.path);
      check();
      if(bytes.length!==pack.size)throw Error('Stale usage pack');
      for(const {item,start,size} of pack.slices){
        check();
        yield verifiedObject(b,item,bytes.subarray(start,start+size));
      }
    }
    return;
  }
  // Older snapshots still work. For GitHub count at most one root lookup
  // per distinct root, one directory and one blob per uncached record.
  const missing=b.index?items.filter(x=>!b.full.has(x.id)):[];
  if(missing.length)budget(b,2*missing.length+new Set(missing.map(x=>b.roots.get(x.id)??'objects')).size);
  for(const item of items){
    check();
    if(b.index&&!b.full.has(item.id))budget(b,3);
    const obj=await fullObject(b,item);
    check();
    yield obj;
  }
}
