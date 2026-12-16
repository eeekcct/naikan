import {expect,test} from 'bun:test';
import {fixtureSource,indexedFiles} from '../src/brain/fixture';
import {openBrain,utf8,type Brain} from '../src/brain/model';
import {GRAPH,ENTITY,EVENT,PROPERTIES} from '../src/brain/graph-profiles';
import {neighborhood,usage,usageRecords} from '../src/brain/entity-graph';
import {UsageBudgetError} from '../src/brain/usage-records';

const first='usage-packs/00000.pack';
const records=(b:Brain)=>usageRecords(neighborhood(b,b.objects.get('model')!));
function sample(n:number,packed=true){
  const f:Record<string,string>={},objects:string[]=[];
  const base={title:'計測',status:'active',revision:1,created_at:'2026-12-01T00:00:00Z',updated_at:'2026-12-01T00:00:00Z'};
  for(const id of ['model','other']){
    objects.push(id);
    f['objects/'+id+'/object.json']=JSON.stringify({...base,id,type:'concept',profiles:{[ENTITY]:{version:1,data:{kind:'product-model'}}}});
  }
  let part=0,bytes=0;
  for(let i=0;i<n;i++){
    const id='r'+String(i).padStart(5,'0');
    objects.unshift(id);
    const raw=JSON.stringify({...base,id,type:'record',summary:'記録'.repeat(32),
      relations:[{type:'brain:instrument',target:i===0?'other':'model'}],
      provenance:{review:i===1?'unreviewed':'confirmed',assertion:'observation',sources:[{locator:'synthetic'}]},
      profiles:{[EVENT]:{version:1,data:{kind:i===2?'use':'run'}},
        ...(i===2||i===3?{}:{[PROPERTIES]:{version:1,data:{values:{'brain:distance':{number:'0.125',unit:'m'}}}}})}})+'\r\n';
    f['objects/'+id+'/object.json']=raw;
    const length=utf8(raw).length;
    if(bytes+length>524288){part++;bytes=0;}
    bytes+=length;
    const path='usage-packs/'+String(part).padStart(5,'0')+'.pack';
    f[path]=(f[path]??'')+raw;
  }
  f['brain.json']=JSON.stringify({id:'demo',protocol:'brain',version:'0.1.0-draft',title:'Synthetic',objects,required_features:[GRAPH],
    ...(packed?{extensions:{'org.brain-tools:usage-packs':1}}:{})});
  return indexedFiles(f,16);
}

test('batch reads verify exact UTF-8 slices and sum all pages with bounded requests',async()=>{
  const f=sample(1204),reads:string[]=[];
  const b=(await openBrain(fixtureSource(f,'large','large',p=>reads.push(p))))!;
  reads.length=0;
  const progress:number[]=[];
  expect(await usage(b,records(b),()=>true,n=>progress.push(n))).toEqual({uses:1202,runs:1201,measured:1200,meters:'150.000'});
  expect(reads).toEqual([first,'usage-packs/00001.pack']);
  expect(progress.at(-1)).toBe(1152);
  expect(b.full.size).toBe(0);
  reads.length=0;
  expect((await usage(b,usageRecords(neighborhood(b,b.objects.get('other')!)),()=>true)).meters).toBe('0.125');
  expect(reads).toEqual([first]);
  let live=true;
  await expect(usage(b,records(b),()=>live,()=>{live=false;})).rejects.toThrow();
},20000);

test('corrupt, missing and truncated cache files never produce a partial total',async()=>{
  for(const bad of ['same-size','truncated','missing']){
    const f=sample(50);
    if(bad==='missing')delete f[first];
    else if(bad==='truncated')f[first]=f[first].slice(0,-1);
    else f[first]=f[first].replaceAll('0.125','0.525');
    const b=(await openBrain(fixtureSource(f,'bad-'+bad)))!;
    await expect(usage(b,records(b),()=>true)).rejects.toThrow();
    expect(b.invalid).not.toBe(true);
  }
});

test('older snapshots exceed 32 records without packs, but preflight insufficient GitHub budget',async()=>{
  const reads:string[]=[];
  const source=fixtureSource(sample(44,false),'legacy','legacy',path=>reads.push(path));
  const b=(await openBrain(source))!;
  reads.length=0;
  source.diagnostics=()=>({requests:235,requestLimit:256});
  await expect(usage(b,records(b),()=>true)).rejects.toThrow(UsageBudgetError);
  expect(reads).toHaveLength(0);
  source.diagnostics=()=>({requests:20+reads.length,requestLimit:256});
  expect(await usage(b,records(b),()=>true)).toEqual({uses:42,runs:41,measured:40,meters:'5.000'});
  expect(reads).toHaveLength(43);
});
