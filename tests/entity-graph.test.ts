import {expect,test} from 'bun:test';
import {documentModel} from '../src/core/reader-content';
import {openBrain,fullObject,utf8} from '../src/brain/model';
import {fixtureSource,indexedFiles} from '../src/brain/fixture';
import {attributes,mentions,neighborhood,occurrence,usage,usageRecords} from '../src/brain/entity-graph';
import {GRAPH,ENTITY,EVENT,PROPERTIES,MENTIONS} from '../src/brain/graph-profiles';
import {sha256} from '../src/brain/hash';

const body='⌚ **黒い時計**を買った。黒い時計と比較した。\r\n';
const digest=sha256(utf8(body));
const profile=(data:unknown)=>({version:1,data});
const edge=(type:string,target:string)=>({type,target});
function files(){
  const f:Record<string,string>={};
  const objects:string[]=[];
  function add(id:string,profiles:object,relations:ReturnType<typeof edge>[]=[],rest:object={}){
    objects.push(id);
    f['objects/'+id+'/object.json']=JSON.stringify({id,type:EVENT in profiles?'record':'concept',
      title:id,status:'active',revision:1,created_at:'2026-01-01T00:00:00Z',updated_at:'2026-01-01T00:00:00Z',
      profiles,relations,provenance:{review:'confirmed',assertion:'statement',sources:[{locator:'synthetic'}]},...rest});
  }
  add('model',{[ENTITY]:profile({kind:'product-model'})});
  for(const id of ['first','second'])add(id,{[ENTITY]:profile({kind:'item'})},[edge('brain:instance-of','model')]);
  add('buy',{[EVENT]:profile({kind:'purchase'}),[PROPERTIES]:profile({values:{'brain:price':{amount:'1234',currency:'JPY'}}}),
    [MENTIONS]:profile({anchors:[{path:'body.md',quote:'黒い時計',prefix:'**',target:'first',sha256:digest}]})},
    [edge('brain:item','first')],{content:[{role:'primary',media_type:'text/markdown',path:'body.md'}]});
  f['objects/buy/body.md']=body;
  objects.push('alias');
  f['objects/alias/object.json']=JSON.stringify({id:'alias',type:'redirect',revision:1,target:'first'});
  for(const [i,number] of ['0.1','0.2',null,'88'].entries()){
    add('run-'+i,{[EVENT]:profile({kind:'run',at:'2026-01-02T12:00:00.00000000'+i+'Z'}),
      ...(number?{[PROPERTIES]:profile({values:{'brain:distance':{number,unit:'m'}}})}:{})},
      [edge('brain:instrument','first'),edge('brain:instrument','alias')],
      i===3?{provenance:{review:'disputed',assertion:'statement',sources:[{locator:'synthetic'}]}}:{});
  }
  add('mention',{},[edge('references','first')]);
  f['brain.json']=JSON.stringify({id:'test',title:'Example',protocol:'brain',version:'0.1.0-draft',objects,required_features:[GRAPH]});
  return f;
}
test('flat and indexed graph group redirected targets, keep replacement use separate and sum exact measured runs',async()=>{
  for(const indexed of [false,true]){
    const reads:string[]=[];
    const b=(await openBrain(fixtureSource(indexed?indexedFiles(files()):files(),'entity-'+indexed,'snap',p=>reads.push(p))))!;
    const rows=neighborhood(b,b.objects.get('first')!);
    if(indexed)expect(reads).toEqual(['brain.json','index/all.json']);
    expect(rows.slice(0,4).map(x=>x.item.id)).toEqual(['run-3','run-2','run-1','run-0']);
    expect(usageRecords(neighborhood(b,b.objects.get('second')!))).toEqual([]);
    expect(await usage(b,usageRecords(rows),()=>true)).toEqual({uses:3,runs:3,measured:2,meters:'0.3'});
    expect(attributes(await fullObject(b,b.objects.get('buy')!))[0].value).toBe('1234 JPY');
    expect(neighborhood(b,b.objects.get('run-0')!)).toHaveLength(1);
  }
});
test('only verified text with a unique context links to the canonical object',async()=>{
  const b=(await openBrain(fixtureSource(indexedFiles(files()),'mentions')))!;
  const obj=await fullObject(b,b.objects.get('buy')!);
  const links=mentions(b,obj,'body.md',utf8(body),body);
  expect(links).toHaveLength(1);
  const doc=documentModel(utf8(body),'markdown',links);
  if(doc.status!=='ready')throw Error('missing document');
  expect(JSON.stringify(doc.document.blocks).split('"target":"first"')).toHaveLength(2);
  expect(mentions(b,obj,'body.md',utf8(body+'!'),body+'!')).toHaveLength(0);
  const anchor={quote:'黒い時計',target:'first',path:'body.md',sha256:digest};
  for(const anchors of [[anchor],[{...anchor,prefix:'**',target:'second'}],[{...anchor,prefix:'**'},{...anchor,prefix:'**'}]]){
    const modified={...obj,raw:{...obj.raw,profiles:{[MENTIONS]:profile({anchors})}}};
    expect(mentions(b,modified,'body.md',utf8(body),body)).toHaveLength(0);
  }
});
test('undeclared graph cannot reinterpret legacy relations or introduce event profiles',async()=>{
  const f=files();
  f['brain.json']=JSON.stringify({...JSON.parse(f['brain.json']),required_features:[]});
  await expect(openBrain(fixtureSource(f))).rejects.toThrow('graph profile');
});

test('local event days and date-only days are distinct',async()=>{
  const b=(await openBrain(fixtureSource(files(),'dates')))!;
  const o=b.objects.get('buy')!;
  const at=new Date(2026,0,2,0,10).toISOString();
  const date=(data:object)=>occurrence({...o,raw:{profiles:{[EVENT]:profile(data)}}}).on;
  expect(date({kind:'purchase',at})).toBe('2026-01-02');
  expect(date({kind:'purchase',on:'2026-01-02'})).toBe('2026-01-02');
});
