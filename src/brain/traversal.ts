import {canonical,current,type Brain,type Obj} from './model';
import {GRAPH} from './graph-profiles';

type Side='in'|'out';
type Row={id:string;roles:string[];qualified_roles?:string[]};
export type Step=Row&{via:string;direction:Side;depth:number};
type Options={goal?:string;depth?:number;roles?:string[];direction?:Side|'both';maxNodes?:number;maxEdges?:number};
type Result={start:string;coverage:'complete'|'partial';scanned:number;items?:Step[];path?:Step[]|null};
type Node={in:Row[];out:Row[]};
const adjacency=new WeakMap<Brain,Map<string,Node>>();
function valid(b:Brain,o?:Obj):o is Obj{return !!o&&o.status==='active'&&current(b,o);}
function resolve(b:Brain,id:string){
  const item=canonical(b,id);
  if(b.invalid||!b.features.includes(GRAPH)||!valid(b,item))throw Error('Unavailable graph target');
  return item.id;
}
function bound(n:number,min:number,max:number){
  if(!Number.isSafeInteger(n)||n<min||n>max)throw Error('Invalid graph limit');
}
// Derive both directions once from the already checked publication. Never share
// offsets, access scope or derived records between snapshot instances.
function index(b:Brain){
  const cached=adjacency.get(b);
  if(cached)return cached;
  const graph=new Map<string,Node>();
  for(const id of [...b.objects.keys()].sort())if(valid(b,b.objects.get(id)))graph.set(id,{in:[],out:[]});
  for(const [id,node] of graph){
    const grouped=new Map<string,Map<string,boolean>>();
    for(const edge of b.objects.get(id)!.relations){
      const target=canonical(b,edge.target);
      if(!target)throw Error('Missing graph target');
      if(!graph.has(target.id))continue;
      let roles=grouped.get(target.id);
      if(!roles)grouped.set(target.id,roles=new Map());
      roles.set(edge.type,!!(edge.qualified||edge.evidence));
    }
    for(const other of [...grouped.keys()].sort()){
      const labels=grouped.get(other)!;
      const roles=[...labels.keys()].sort(),qualified=roles.filter(r=>labels.get(r));
      const group=qualified.length?{roles,qualified_roles:qualified}:{roles};
      node.out.push({id:other,...group});
      graph.get(other)!.in.push({id,...group});
    }
  }
  adjacency.set(b,graph);
  return graph;
}
function copy(row:Row):Row{
  return {id:row.id,roles:[...row.roles],...(row.qualified_roles?{qualified_roles:[...row.qualified_roles]}:{})};
}
export function windowOf(b:Brain,start:string,direction:Side,offset=0,limit=20){
  bound(offset,0,Number.MAX_SAFE_INTEGER);bound(limit,1,100);
  const id=resolve(b,start),rows=index(b).get(id)![direction],total=rows.length;
  return {id,direction,total,items:rows.slice(offset,offset+limit).map(copy),next_offset:offset+limit<total?offset+limit:null};
}
export function traverse(b:Brain,start:string,options:Options={}):Result{
  const {depth=2,direction='both',maxNodes=1000,maxEdges=10000}=options;
  bound(depth,0,32);bound(maxNodes,1,100000);bound(maxEdges,1,1000000);
  if(!['in','out','both'].includes(direction))throw Error('Invalid direction');
  start=resolve(b,start);
  const goal=options.goal===undefined?undefined:resolve(b,options.goal);
  const roles=new Set(options.roles);
  const sides:Side[]=direction==='both'?['out','in']:[direction];
  const queue=[start],seen=new Map<string,Step>();
  let scanned=0;
  function finish(coverage:Result['coverage']):Result{
    const result:Result={start,coverage,scanned};
    if(goal===undefined)result.items=[...seen.values()];
    else if(goal===start||seen.has(goal)){
      result.path=[];
      for(let id=goal;id!==start;){
        const step=seen.get(id)!;
        result.path.unshift(step);id=step.via;
      }
    }else if(coverage==='complete')result.path=null;
    return result;
  }
  if(goal===start||!depth)return finish('complete');
  const graph=index(b);
  for(const via of queue){
    const level=seen.get(via)?.depth??0;
    if(level>=depth)break;
    for(const side of sides)for(const row of graph.get(via)![side]){
      if(scanned===maxEdges)return finish('partial');
      scanned++;
      if(row.id===start||seen.has(row.id)||(roles.size&&!row.roles.some(r=>roles.has(r))))continue;
      if(queue.length===maxNodes)return finish('partial');
      seen.set(row.id,{...copy(row),direction:side,depth:level+1,via});
      if(row.id===goal)return finish('complete');
      queue.push(row.id);
    }
  }
  return finish('complete');
}
