import {expect,test} from 'bun:test';
import {openBrain,fullObject} from '../src/brain/model';
import {fixtureSource,indexedFiles} from '../src/brain/fixture';
import {ENTITY,EVENT,GRAPH,PROPERTIES} from '../src/brain/graph-profiles';
import {WEB,PROPERTY,propertyProofs,webLinks,webTarget} from '../src/brain/linked-relations';
import {attributes,usage} from '../src/brain/entity-graph';

const proof={assertion:'statement',review:'confirmed',sources:[{object:'manual',revision:1}]};
const link={rel:'manual',url:'https://example.org/doc%20name#abc',label:'Guide'};
const checked='2026-02-01T09:00:00+09:00';
const details={'demo:mass':{label:'Mass',condition:'Nylon band',verified_at:checked,provenance:proof}};
const profile=(data:unknown)=>({version:1,data});
const web=profile({links:[link]});
const facts={
  [ENTITY]:profile({kind:'product-model'}),
  [PROPERTIES]:profile({values:{'demo:mass':{number:'35.0',unit:'g'}}}),
  'brain:property-evidence':profile({by_key:details}),
  'brain:web-links':web,
};
function files(profiles:object,features=[WEB,GRAPH,PROPERTY],type='concept'){
  const meta={title:'Fixture',status:'active',revision:1,updated_at:'2026-02-01T00:00:00Z'};
  return {'brain.json':JSON.stringify({protocol:'brain',version:'0.1.0-draft',id:'demo',title:'Demo',
    objects:['item','manual'],required_features:features}),
    'objects/item/object.json':JSON.stringify({...meta,id:'item',type,profiles,provenance:proof}),
    'objects/manual/object.json':JSON.stringify({...meta,id:'manual',type:'record'})};
}
test('standalone web links and exact property evidence load only with their owner',async()=>{
  const standalone=(await openBrain(fixtureSource(files({'brain:web-links':web},[WEB],'project'))))!;
  expect(webLinks(standalone.objects.get('item')!)).toEqual([link]);
  const indexed=indexedFiles(files(facts)),reads:string[]=[];
  expect(indexed['index/all.json']).not.toContain('example.org');
  const b=(await openBrain(fixtureSource(indexed,'demo','details',p=>reads.push(p))))!;
  expect(reads.some(p=>p.startsWith('objects/'))).toBeFalse();
  const o=await fullObject(b,b.objects.get('item')!);
  expect(webLinks(o)).toEqual([link]);
  expect(propertyProofs(o)).toEqual(details);
  expect(attributes(o)).toEqual([{key:'demo:mass',value:'35.0 g'}]);
  expect(reads).not.toContain('objects/manual/object.json');
});
test('reject undeclared, orphaned and stale claims including fractional times',async()=>{
  for(const flags of [[GRAPH,PROPERTY],[GRAPH,WEB],[WEB,PROPERTY]]){
    await expect(openBrain(fixtureSource(files(facts,flags)))).rejects.toThrow();
  }
  for(const change of [{verified_at:'2026-02-01T00:00:00.00000001Z'}, {verified_at:'2025-02-29T00:00:00Z'},
    {condition:''},{provenance:{...proof,sources:[]}},{provenance:{...proof,sources:[{object:'manual',revision:2}]}},
    {provenance:{...proof,sources:[{object:'missing'}]}}]){
    const data=profile({by_key:{'demo:mass':{...details['demo:mass'],...change}}});
    await expect(openBrain(fixtureSource(files({...facts,'brain:property-evidence':data})))).rejects.toThrow();
  }
  await expect(openBrain(fixtureSource(files({...facts,[PROPERTIES]:profile({values:{}})})))).rejects.toThrow();
});
test('only explicit web destinations, no embedded credentials or ambiguous links',async()=>{
  for(const url of ['javascript:void(0)','https:///test','file:///a','https://x@y','https://a%40b','https://a:0',
    'https://example.org/a\n','https://example.org/%xx','https://example.org:99999','https://x\\y']){
    expect(webTarget(url)).toBeUndefined();
  }
  expect(webTarget(link.url)).toBe(link.url);
  expect(webTarget('https://example.org:443/a/../b')).toBe('https://example.org/b');
  const duplicate=profile({links:[link,{...link,label:'Again'}]});
  await expect(openBrain(fixtureSource(files({'brain:web-links':duplicate},[WEB])))).rejects.toThrow();
});
test('disputed or conditional distance cannot inflate usage totals',async()=>{
  for(const entry of [{provenance:{...proof,review:'disputed'}},{condition:'Estimate',provenance:proof},{provenance:proof}]){
    const records=files({[EVENT]:profile({kind:'run'}),[PROPERTIES]:profile({values:{'brain:distance':{number:'1000',unit:'m'}}}),
      'brain:property-evidence':profile({by_key:{'brain:distance':entry}})},[GRAPH,PROPERTY],'record');
    const b=(await openBrain(fixtureSource(indexedFiles(records))))!;
    const result=await usage(b,[b.objects.get('item')!],()=>true);
    expect(result.runs).toBe(1);
    expect(result.meters).toBe(entry.provenance===proof&&!entry.condition?'1000':null);
  }
});
