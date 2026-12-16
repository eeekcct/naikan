import {pinnedWindow} from '../src/brain/graph-window';
import {expect,test} from 'bun:test';
import {openBrain,fullObject,utf8,type Dict} from '../src/brain/model';
import {fixtureSource,indexedFiles} from '../src/brain/fixture';
import {GRAPH,ENTITY,EVENT} from '../src/brain/graph-profiles';
import {edgeProofs,EXTERNAL,EVIDENCE,TYPED,pins} from '../src/brain/linked-relations';
import {neighborhood,usage} from '../src/brain/entity-graph';
import {traverse,windowOf} from '../src/brain/traversal';
import {resolvePin} from '../src/brain/external-link';
import {sha256} from '../src/brain/hash';

const provenance={sources:[{locator:'example:test'}],review:'confirmed',assertion:'observation'};
const profile=(kind:string)=>({version:1,data:{kind}});
function fixture(objects:Record<string,Dict>,features=[GRAPH,TYPED,EVIDENCE,EXTERNAL],id='demo'){
  const files:Record<string,string>={'brain.json':JSON.stringify({protocol:'brain',version:'0.1.0-draft',
    title:id,id,objects:Object.keys(objects),required_features:features})};
  for(const [key,fields] of Object.entries(objects)){
    files['objects/'+key+'/object.json']=JSON.stringify({id:key,type:'concept',title:key,status:'active',revision:1,...fields});
  }
  return files;
}
const tech={profiles:{[ENTITY]:profile('technology')}};
const link={type:'brain:uses',target:'alias',evidence:{provenance,confidence:'medium'}};
function data(){
  const files=fixture({
    project:{type:'project',relations:[{type:'references',target:'z'},link,{type:'related_to',target:'a'}]},
    a:tech,z:tech,goal:{relations:[{type:'references',target:'a'},{type:'references',target:'z'}]},
  });
  const m=JSON.parse(files['brain.json']);m.objects.push('alias');files['brain.json']=JSON.stringify(m);
  files['objects/alias/object.json']=JSON.stringify({type:'redirect',id:'alias',target:'a',revision:1});
  return files;
}
test('the index exposes only qualification and resolves reverse evidence from the canonical owner',async()=>{
  const files=indexedFiles(data());
  expect(files['index/all.json']).not.toContain('example:test');
  const b=(await openBrain(fixtureSource(files)))!;
  const a=b.objects.get('a')!,owner=b.objects.get('project')!;
  expect(neighborhood(b,a).find(r=>r.item===owner)?.qualified).toBe(true);
  expect(await edgeProofs(b,owner,'a')).toEqual([link]);
  expect(windowOf(b,'alias','in',1,1)).toEqual({id:'a',direction:'in',total:2,next_offset:null,
    items:[{id:'project',roles:['brain:uses','related_to'],qualified_roles:['brain:uses']}]});
});
test('tampered qualification cannot be promoted to a verified fact',async()=>{
  const files=indexedFiles(data());
  files['objects/project/object.json']=files['objects/project/object.json'].replace('medium','xxxxxx');
  const b=(await openBrain(fixtureSource(files)))!;
  await expect(fullObject(b,b.objects.get('project')!)).rejects.toThrow();
  expect(b.invalid).toBe(true);
});
test('breadth first ordering, depth, direction, budgets and defensive copies',async()=>{
  const b=(await openBrain(fixtureSource(data())))!;
  const result=traverse(b,'project',{goal:'goal'});
  expect(result.path?.map(s=>s.id)).toEqual(['a','goal']);
  expect(result.path?.[1].direction).toBe('in');
  result.path![0].roles.pop();
  expect(windowOf(b,'project','out',0,1).items[0].roles).toHaveLength(2);
  expect(traverse(b,'project',{goal:'goal',direction:'out'}).path).toBeNull();
  expect(traverse(b,'alias',{goal:'a'}).path).toEqual([]);
  expect(traverse(b,'project',{depth:0}).items).toEqual([]);
  expect(traverse(b,'project',{goal:'goal',maxNodes:1})).toEqual({start:'project',coverage:'partial',scanned:1});
  expect(traverse(b,'project',{goal:'goal',maxEdges:1,roles:['absent']})).toEqual({start:'project',coverage:'partial',scanned:1});
  expect(traverse(b,'project',{roles:['brain:uses']}).items?.[0].roles).toEqual(['brain:uses','related_to']);
  expect(()=>traverse(b,'missing')).toThrow();
  expect(()=>traverse(b,'a',{depth:33})).toThrow();
  expect(()=>windowOf(b,'a','in',0,101)).toThrow();
});
test('roles require opt-in, valid endpoints, canonical uniqueness and evidence declarations',async()=>{
  const bad={owner:{relations:[{type:'brain:uses',target:'a'}]},a:tech};
  expect(await openBrain(fixtureSource(fixture(bad,[GRAPH])))).toBeTruthy();
  for(const files of [fixture(bad),fixture({},[TYPED]),fixture({a:{relations:[{type:'references',target:'a',qualified:true}]}}),
    fixture({a:{relations:[{type:'references',target:'a',evidence:{provenance}}]}},[GRAPH])]){
    await expect(openBrain(fixtureSource(files))).rejects.toThrow();
  }
  const f=data(),key='objects/project/object.json',o=JSON.parse(f[key]);
  o.relations.push({type:link.type,target:'a'});f[key]=JSON.stringify(o);
  await expect(openBrain(fixtureSource(indexedFiles(f)))).rejects.toThrow();
});
test('per-device evidence checks inclusive and exclusive instants at full precision',async()=>{
  const at='2026-03-04T00:00:00.123456789Z';
  const event={version:1,data:{kind:'run',at}};
  const cases=[{valid_from:'2026-03-04T09:00:00.123456789+09:00'},{valid_until:at},
    {valid_from:'2026-03-04T00:00:00.1234567891Z'},{condition:'daylight'},{provenance:{...provenance,review:'disputed'}},
    {valid_until:'2026-03-04T00:00:00.1234567891Z'}];
  const objects:Record<string,Dict>={a:{},b:{}};
  cases.forEach((v,i)=>objects['run-'+i]={type:'record',provenance,profiles:{[EVENT]:event},relations:[
    {type:'brain:instrument',target:'a',evidence:{provenance,...v}},{type:'brain:instrument',target:'b'}]});
  for(const files of [fixture(objects),indexedFiles(fixture(objects))]){
    const b=(await openBrain(fixtureSource(files)))!;
    const records=cases.map((_,i)=>b.objects.get('run-'+i)!);
    const count=async(id:string)=>(await usage(b,records,()=>true,undefined,undefined,id)).uses;
    expect(await count('a')).toBe(2);expect(await count('b')).toBe(6);
  }
});
test('malformed or empty validity intervals are rejected even with a single bound',async()=>{
  for(const v of [{valid_until:'2026-02-30T00:00:00Z'},{valid_from:'2026-03-04'},
    {valid_from:'2026-03-04T00:00:00Z',valid_until:'2026-03-04T00:00:00Z'}]){
    const f=fixture({a:{relations:[{type:'references',target:'b',evidence:{provenance,...v}}]},b:{}});
    await expect(openBrain(fixtureSource(f))).rejects.toThrow();
  }
});
test('external references stay out of the local graph and need an exact explicit grant',async()=>{
  const remote=fixture({a:{...tech,title:'Remote'}},[GRAPH],'catalog');
  const pin={brain:'catalog',target:'a',revision:1,type:'brain:uses',sha256:sha256(utf8(remote['objects/a/object.json']))};
  const local=fixture({a:{type:'project',profiles:{'brain:external-links':{version:1,data:{links:[pin]}}}}});
  const b=(await openBrain(fixtureSource(indexedFiles(local))))!;
  const owner=await fullObject(b,b.objects.get('a')!);
  expect(pins(owner)).toEqual([pin]);expect(pins(b.objects.get('a')!)).toEqual([]);
  expect(traverse(b,'a').items).toEqual([]);
  const reads:string[]=[];
  const source=fixtureSource(remote,'catalog','fixed',path=>reads.push(path));
  const grant={source,snapshot:source.key};
  const miss={status:'unavailable',coverage:'partial'} as const;
  expect(await resolvePin(owner,pin)).toEqual(miss);
  expect(await resolvePin(owner,pin,{source,snapshot:'other'})).toEqual(miss);
  expect(reads).toHaveLength(0);
  expect(await resolvePin(owner,pin,grant)).toEqual({status:'resolved',title:'Remote',type:'concept'});
  for(const change of [{brain:'missing'},{revision:2},{sha256:'a'.repeat(64)},{target:'unknown'},{type:'brain:lead'}])
    expect(await resolvePin(owner,{...pin,...change},grant)).toEqual(miss);
  expect(reads.every(path=>path==='brain.json'||path==='objects/a/object.json')).toBe(true);
});
test('pinned reverse windows skip earlier pages and reject changed scope, snapshot and damaged bytes',async()=>{
  const manifest=utf8('{"id":"demo"}'),files=new Map<string,Uint8Array>(),reads:string[]=[];
  function page(kind:string,content:Dict,count:number){
    const bytes=utf8(JSON.stringify({kind,...content})),hash=sha256(bytes);
    files.set('_pages/'+hash.slice(0,2)+'/'+hash+'.json',bytes);
    return {count,sha256:hash,size:bytes.length};
  }
  const a=page('edges',{items:[{id:'a',roles:['references']}]},1);
  const b=page('edges',{items:[{id:'b',roles:['references']}]},1);
  const group=page('edges',{children:[a,b]},2);
  const root=page('adjacency',{items:[{id:'alias',target:'main'},{id:'main',in:group,out:[]}]},2);
  const desc=utf8(JSON.stringify({version:1,manifest_sha256:sha256(manifest),brain:'demo',scope:'private',root}));
  files.set('graph-index.json',desc);
  const binding={brain:'demo',scope:'private',manifest,pin:sha256(desc),read:async(path:string)=>{reads.push(path);return files.get(path)!;}};
  expect(await pinnedWindow(binding,'alias','in',1,1)).toEqual({id:'main',direction:'in',total:2,
    items:[{id:'b',roles:['references']}],next_offset:null});
  expect(reads.some(p=>p.includes(a.sha256))).toBe(false);
  for(const change of [{pin:'x'},{scope:'shared'},{manifest:utf8('{}')},{brain:'other'}])
    await expect(pinnedWindow({...binding,...change},'main','in')).rejects.toThrow();
  files.set(reads.find(p=>p.includes(b.sha256))!,utf8('{}'));
  await expect(pinnedWindow(binding,'main','in')).rejects.toThrow();
});

test('a provenance revision must exist on the referenced redirect itself, in every layout',async()=>{
  for(const indexed of [false,true])for(const revision of [1,2]){
    const files=data(),key='objects/project/object.json';
    const project=JSON.parse(files[key]);
    project.relations[1].evidence.provenance.sources=[{object:'alias',revision}];
    files[key]=JSON.stringify(project);
    const a=JSON.parse(files['objects/a/object.json']);
    a.revision=3;
    files['objects/a/object.json']=JSON.stringify(a);
    const read=async()=>{
      const b=(await openBrain(fixtureSource(indexed?indexedFiles(files):files)))!;
      return fullObject(b,b.objects.get('project')!);
    };
    if(revision===1)expect((await read()).id).toBe('project');
    else await expect(read()).rejects.toThrow();
  }
});
test('a descriptor cannot relabel another Brain even if the manifest digest matches',async()=>{
  const manifest=utf8('{"id":"different"}'),page=utf8(JSON.stringify({kind:'adjacency',items:[{id:'start',in:[],out:[]}]}));
  const root={count:1,size:page.length,sha256:sha256(page)};
  const desc=utf8(JSON.stringify({version:1,manifest_sha256:sha256(manifest),brain:'demo',scope:'local',root}));
  const binding={brain:'demo',scope:'local',manifest,pin:sha256(desc),read:async(path:string)=>path==='graph-index.json'?desc:page};
  await expect(pinnedWindow(binding,'start','in')).rejects.toThrow();
});
