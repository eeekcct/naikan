import {descriptor,decode,verifyBytes} from './index-cache';
import {dict,isId,list,parse,parseManifest,utf8,type Dict} from './model';
import {sha256} from './hash';

// The caller supplies a separately verified descriptor pin bound to the access
// scope and publication. Never infer an index location or pin from brain.json.
type Binding={brain:string;scope:string;manifest:Uint8Array;pin:string;read:(path:string)=>Promise<Uint8Array>};
function check(ok:unknown):asserts ok{if(!ok)throw Error('Invalid adjacency index');}
function ref(value:unknown){
  const raw=dict(value),n=raw.count;
  check(Object.keys(raw).length===3&&typeof n==='number'&&Number.isSafeInteger(n)&&n>=0);
  return {...descriptor(raw),count:n};
}
function roles(value:unknown):string[]{
  check(Array.isArray(value)&&value.length>0&&value.every((r,i)=>typeof r==='string'&&r.length&&(!i||value[i-1]<r)));
  return value;
}
function row(item:Dict){
  check(isId(item.id)&&Object.keys(item).every(k=>['id','roles','qualified_roles'].includes(k)));
  const all=roles(item.roles),result={id:item.id,roles:all};
  if(!('qualified_roles'in item))return result;
  const qualified=roles(item.qualified_roles);
  check(qualified.every(r=>all.includes(r)));
  return {...result,qualified_roles:qualified};
}
export async function pinnedWindow(binding:Binding,start:string,direction:'in'|'out',offset=0,limit=20){
  check(isId(start)&&['in','out'].includes(direction)&&Number.isSafeInteger(offset)&&offset>=0&&
    Number.isInteger(limit)&&limit>=1&&limit<=100);
  const {read,brain,scope,pin,manifest}=binding;
  const bytes=await read('graph-index.json');
  check(bytes.length<=524288&&sha256(bytes)===pin);
  const descriptor=parse(decode(bytes));
  check(Object.keys(descriptor).length===5&&descriptor.version===1&&isId(brain)&&descriptor.brain===brain&&parseManifest(decode(manifest)).id===brain&&
    scope.length&&descriptor.scope===scope&&descriptor.manifest_sha256===sha256(manifest));
  let budget=256;
  async function page(kind:string,p:ReturnType<typeof ref>){
    check(--budget>=0);
    const data=await read('_pages/'+p.sha256.slice(0,2)+'/'+p.sha256+'.json');
    verifyBytes(data,p);
    const node=parse(decode(data));
    check(node.kind===kind&&Object.keys(node).length===2);
    return node;
  }
  async function entry(id:string){
    const key=sha256(utf8(id));
    let p=ref(descriptor.root),prefix='';
    for(;;){
      const node=await page('adjacency',p);
      if('items'in node){
        const items=list(node.items);
        check(items.length===p.count&&items.length<=128);
        let last='';
        for(const item of items){
          check(isId(item.id)&&item.id>last&&sha256(utf8(item.id)).startsWith(prefix));
          last=item.id;
        }
        return dict(items.find(item=>item.id===id));
      }
      const children=dict(node.children),digit=key[prefix.length];
      check(digit&&Object.keys(children).every(k=>/^[0-9a-f]$/.test(k))&&
        Object.values(children).reduce<number>((n,v)=>n+ref(v).count,0)===p.count);
      prefix+=digit;p=ref(children[digit]);
    }
  }
  let record=await entry(start);
  if('target'in record){
    check(isId(record.target)&&Object.keys(record).length===2);
    record=await entry(record.target);
  }
  check(isId(record.id)&&'in'in record&&'out'in record&&Object.keys(record).length===3);
  const group=record[direction],items:ReturnType<typeof row>[]=[];
  let last='';
  function collect(rows:Dict[],base:number){
    for(const [i,item] of rows.entries()){
      const value=row(item);
      check(value.id>last);last=value.id;
      if(base+i>=offset&&base+i<offset+limit)items.push(value);
    }
  }
  async function visit(p:ReturnType<typeof ref>,base:number,depth:number){
    if(base>=offset+limit||base+p.count<=offset)return;
    check(depth<=64);
    const node=await page('edges',p);
    if('items'in node){
      const rows=list(node.items);
      check(rows.length===p.count&&rows.length<=128);
      collect(rows,base);
    }else{
      const children=list(node.children).map(ref);
      check(children.length>0&&children.length<=64&&children.reduce((n,c)=>n+c.count,0)===p.count);
      for(const child of children){await visit(child,base,depth+1);base+=child.count;}
    }
  }
  const total=Array.isArray(group)?group.length:ref(group).count;
  if(Array.isArray(group)){check(total<=16);collect(list(group),0);}
  else await visit(ref(group),0,0);
  check(items.length===Math.max(0,Math.min(total-offset,limit)));
  return {id:record.id,direction,total,items,next_offset:offset+limit<total?offset+limit:null};
}
