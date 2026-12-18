import {expect,test} from 'bun:test';
import {CREATIVE,PRODUCTS,PUBLISHING,RUNNING,TRANSACTIONS,runningEnabled} from '../src/brain/domains';
import {usage} from '../src/brain/entity-graph';
import {fixtureSource,indexedFiles} from '../src/brain/fixture';
import {CONTEXT,ENTITY,EVENT,GRAPH,PROPERTIES} from '../src/brain/graph-profiles';
import {EXTERNAL,TYPED} from '../src/brain/linked-relations';
import {openBrain,fullObject,type Dict} from '../src/brain/model';

const profile=(data:Dict)=>({version:1,data});
const event=(kind:string,number='12.300',unit='m')=>({type:'record',profiles:{
  [EVENT]:profile({kind}),[PROPERTIES]:profile({values:{'brain:distance':{number,unit}}})}});
const role=(type:string)=>({relations:[{type,target:'target'}]});
let serial=0;
async function read(features:string[],fields:Dict={},indexed=false){
  const files:Record<string,string>={'brain.json':JSON.stringify({id:'demo',protocol:'brain',version:'0.1.0-draft',
    title:'Demo',objects:['source','target'],required_features:features})};
  for(const id of ['source','target']){
    files['objects/'+id+'/object.json']=JSON.stringify({id,title:id,type:'concept',status:'active',revision:1,
      provenance:{sources:[{locator:'demo'}],assertion:'statement',review:'confirmed'},...(id==='source'?fields:{})});
  }
  return (await openBrain(fixtureSource(indexed?indexedFiles(files):files,'domain-'+serial++)))!;
}

test('domain dependencies are cumulative and publishing alone needs no graph',async()=>{
  await read([PUBLISHING],{type:'work',data:{editions:[]}});
  for(const flag of [PRODUCTS,TRANSACTIONS,CREATIVE,RUNNING])
    await expect(read([flag])).rejects.toThrow(GRAPH);
  await expect(read([GRAPH,CREATIVE])).rejects.toThrow(TYPED);
  await expect(read([PUBLISHING,'example:unknown'])).rejects.toThrow('Unsupported required feature');
});

test('missing declarations fail on both direct and projected reads',async()=>{
  for(const indexed of [true,false]){
    const cases:[string,Dict,string[]][]=[
      [PUBLISHING,{type:'work',data:{editions:[]}},[GRAPH,PRODUCTS]],
      [RUNNING,event('run'),[]],[PRODUCTS,event('failure'),[]],
      [PRODUCTS,role('brain:instance-of'),[]],[PRODUCTS,role('brain:manufacturer'),[]],
      [PRODUCTS,role('brain:component'),[CONTEXT]],[PRODUCTS,role('brain:configuration-of'),[CONTEXT]],
      [TRANSACTIONS,event('purchase'),[]],[TRANSACTIONS,event('sale'),[]],[TRANSACTIONS,event('transfer'),[]],
      [TRANSACTIONS,role('brain:from'),[]],[TRANSACTIONS,role('brain:to'),[]],
      [TRANSACTIONS,role('brain:seller'),[CONTEXT]],[CREATIVE,role('brain:lead'),[TYPED]],
    ];
    for(const [flag,fields,extra] of cases){
      const features=flag===PUBLISHING?extra:[GRAPH,PUBLISHING,...extra];
      await expect(read(features,fields,indexed)).rejects.toThrow(flag);
    }
  }
  for(const opaque of ['brain:seller','brain:component','brain:lead'])
    await read([GRAPH,PUBLISHING],role(opaque));
  await read([GRAPH,PUBLISHING],{profiles:{[ENTITY]:profile({kind:'product-model'})}});
});

test('hidden external roles are checked on canonical access without fetching a remote Brain',async()=>{
  const fields={type:'work',data:{editions:[]},profiles:{'brain:external-links':profile({links:[
    {brain:'other',target:'character',type:'brain:lead',revision:1,sha256:'a'.repeat(64)}]})}};
  const features=[GRAPH,TYPED,EXTERNAL,PUBLISHING];
  await expect(read(features,fields)).rejects.toThrow(CREATIVE);
  const b=await read(features,fields,true);
  await expect(fullObject(b,b.objects.get('source')!)).rejects.toThrow();
  await read([...features,CREATIVE],fields);
});

test('previous draft markers remain readable and new owner profiles retain their payload',async()=>{
  const data=profile({label:'demo'});
  for(const key of ['book','architecture','model-3d','comparison','learning-path']){
    const old={profiles:{['brain:'+key]:data}};
    await read([],old);
    await expect(read([PUBLISHING],old)).rejects.toThrow('Retired');
    const fields={profiles:{['demo:'+key]:data}};
    const b=await read([PUBLISHING],fields,true);
    expect((await fullObject(b,b.objects.get('source')!)).raw.profiles).toEqual(fields.profiles);
  }
});

test('walks retain exact metres without contributing to running metrics',async()=>{
  const walk=event('demo:walk');
  const b=await read([GRAPH,PUBLISHING],walk);
  expect(runningEnabled(b.features)).toBe(false);
  await expect(usage(b,[],()=>true)).rejects.toThrow('not enabled');
  const running=await read([GRAPH,RUNNING],walk,true);
  const o=await fullObject(running,running.objects.get('source')!);
  expect(o.raw.profiles).toEqual(walk.profiles);
  expect(await usage(running,[o],()=>true)).toEqual({uses:0,runs:0,measured:0,meters:null});
  await read([GRAPH,PUBLISHING],event('demo:walk','-0.00'));
  for(const bad of [event('demo:walk','-1'),event('demo:walk','1','km'),event('run','1e3')])
    await expect(read([GRAPH,RUNNING],bad)).rejects.toThrow('distance');
});
