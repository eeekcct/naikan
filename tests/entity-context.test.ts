import {expect,test} from 'bun:test';
import {CONTEXT,eventActors,contextSection} from '../src/brain/entity-context';
import {GRAPH,ENTITY,EVENT} from '../src/brain/graph-profiles';
import {EVIDENCE} from '../src/brain/linked-relations';
import {neighborhood,connections} from '../src/brain/entity-graph';
import {combineNeighbors,groupLinks} from '../src/brain/entity-view';
import {openBrain,fullObject} from '../src/brain/model';
import {fixtureSource,indexedFiles} from '../src/brain/fixture';

const prov={review:'confirmed',assertion:'statement',sources:[{locator:'example'}]};
const entity=(kind:string)=>({[ENTITY]:{version:1,data:{kind}}});
const role=(type:string,target:string,quantity?:number)=>({type:'brain:'+type,target,quantity});
function sample(){
  const files:Record<string,string>={};
  const ids=['unit','model','system','seller','buyer','inventory','sale','note'];
  for(const id of ids){
    const event=id==='sale',config=id==='inventory';
    const kind=id==='seller'?'organization':id==='buyer'?'person':id==='model'?'product-model':'item';
    files['objects/'+id+'/object.json']=JSON.stringify({id,title:id,type:event||config?'record':'concept',
      revision:1,status:'active',created_at:'2026-01-01T00:00:00Z',updated_at:'2026-01-01T00:00:00Z',provenance:prov,
      profiles:event?{[EVENT]:{version:1,data:{kind:'purchase'}}}:config||id==='note'?{}:entity(kind),
      relations:event?[role('actor','buyer'),role('seller','seller'),role('item','model',2)]:
        config?[role('configuration-of','system'),{...role('component','model',3),evidence:{provenance:prov}},role('component','unit')]:
        id==='model'?[{type:'references',target:'inventory'}]:[]});
  }
  files['brain.json']=JSON.stringify({id:'context',title:'Demo',version:'0.1.0-draft',protocol:'brain',objects:ids,required_features:[GRAPH,CONTEXT,EVIDENCE]});
  return files;
}
test('purchases, explicit actors and qualified component counts survive indexed and direct reads',async()=>{
  for(const indexed of [false,true]){
    const f=sample(),b=(await openBrain(fixtureSource(indexed?indexedFiles(f):f)))!;
    const model=b.objects.get('model')!,inventory=b.objects.get('inventory')!;
    const {history,links}=connections(b,model);
    expect(history[0].quantities).toEqual({'brain:item':2});
    expect([...eventActors(b,history[0].item).keys()]).toEqual(['buyer']);
    expect(contextSection(inventory)).toBe('configuration');
    const combined=combineNeighbors(links);
    expect(groupLinks(model,combined)[0].key).toBe('configurations');
    expect(combined[0].quantities).toEqual({'brain:component':3});
    expect(combined[0].qualified).toBe(true);
    expect(neighborhood(b,inventory).find(x=>x.item.id==='unit')?.quantities).toBeUndefined();
    expect((await fullObject(b,inventory)).relations[1].quantity).toBe(3);
    expect(groupLinks(inventory,neighborhood(b,inventory)).map(g=>g.key)).toEqual(['host','components','models']);
  }
});
test('context requires opt-in and rejects ambiguous or impossible quantities and parties',async()=>{
  for(const [file,from,to] of [
    ['brain.json',CONTEXT,'missing'],['inventory','"quantity":3','"quantity":0'],
    ['inventory','"quantity":3','"quantity":1.5'],['inventory','"target":"unit"','"target":"model"'],
    ['inventory','"target":"system"','"target":"model"'],['inventory','"target":"unit"','"target":"note"'],
    ['sale','"target":"model"','"target":"unit"'],['sale','"target":"buyer"','"target":"system"'],
    ['sale','"target":"seller"','"target":"model"'],['sale','"brain:item"','"references"']
  ]){
    const f=sample(),path=file==='brain.json'?file:'objects/'+file+'/object.json';
    f[path]=f[path].replace(from,to);
    await expect(openBrain(fixtureSource(f))).rejects.toThrow();
  }
});
