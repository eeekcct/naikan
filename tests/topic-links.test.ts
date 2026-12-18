import {expect,test} from 'bun:test';
import {categorySections,topicLinks} from '../src/brain/topic-links';
import {collection,fullObject,openBrain} from '../src/brain/model';
import {CONTEXT,ENTITY,EVENT,GRAPH} from '../src/brain/graph-profiles';
import {TYPED,EVIDENCE} from '../src/brain/linked-relations';
import {TAXONOMY_FEATURE} from '../src/brain/taxonomy';
import {fixtureSource,indexedFiles} from '../src/brain/fixture';

const provenance={review:'confirmed',assertion:'statement',sources:[{locator:'fixture'}]};
const entity=(kind:string)=>({[ENTITY]:{version:1,data:{kind}}});
const ref=(target:string)=>({type:'references',target});
function sample(){
  const definitions:Record<string,object>={
    topic:{profiles:{'brain:taxonomy':{version:1,data:{kind:'category'}}}},
    guide:{relations:['unit','alias','unknown','old','stale','model','log','list'].map(ref)},
    unit:{profiles:entity('item')},model:{profiles:entity('product-model')},
    old:{profiles:entity('item'),status:'archived'},
    stale:{profiles:entity('item'),derivation:{sources:[{object:'guide',revision:2}]}},
    log:{type:'collection',data:{query:{ids:['event']},views:[{kind:'list'}]}},
    event:{type:'record',profiles:{[EVENT]:{version:1,data:{kind:'visit'}}}},
    list:{type:'collection',data:{query:{categories_all:['topic'],ids:['guide']},views:[{kind:'list'}]},relations:[ref('log')]},
    directory:{type:'collection',data:{query:{ids:['unit','model']},views:[{kind:'list'}]}},
    project:{type:'project',relations:[
      ref('lang'),{type:'brain:implemented-in',target:'lang',evidence:{provenance}},ref('alias-lang'),
      {type:'brain:uses',target:'candidate',evidence:{provenance,condition:'Only in the prototype'}},
      ref('tool'),{type:'brain:uses',target:'unknown-use',evidence:{provenance:{...provenance,review:'unreviewed'}}}]},
    lang:{profiles:entity('language')},tool:{profiles:entity('tool'),relations:[ref('guide')]},
    candidate:{profiles:entity('service')},'unknown-use':{profiles:entity('technology')},
  };
  const files:Record<string,string>={};
  const objects=Object.keys(definitions);
  for(const [id,fields] of Object.entries(definitions)){
    files['objects/'+id+'/object.json']=JSON.stringify({id,title:id,type:'concept',status:'active',revision:1,
      created_at:'2026-01-01T00:00:00Z',updated_at:'2026-01-01T00:00:00Z',provenance,
      ...(id==='topic'?{}:{classifications:['topic']}),...fields});
  }
  for(const [id,target] of [['alias','unit'],['alias-lang','lang']]){
    objects.push(id);
    files['objects/'+id+'/object.json']=JSON.stringify({id,type:'redirect',target,revision:1});
  }
  files['brain.json']=JSON.stringify({protocol:'brain',version:'0.1.0-draft',id:'sample',title:'Sample',objects,
    required_features:[GRAPH,CONTEXT,TYPED,EVIDENCE,TAXONOMY_FEATURE]});
  return files;
}
for(const indexed of [false,true])test('topics preserve intentional directories and direct, current shortcuts, indexed='+indexed,async()=>{
  const source=sample(),b=(await openBrain(fixtureSource(indexed?indexedFiles(source):source)))!;
  const obj=(id:string)=>b.objects.get(id)!;
  expect(collection(b,obj('list')).map(o=>o.id)).toEqual(['guide']);
  expect(collection(b,obj('directory')).map(o=>o.id)).toEqual(['model','unit']);
  const groups=topicLinks(b,obj('guide'));
  expect(groups.map(g=>[g.key,g.items.map(x=>x.item.id)])).toEqual([['gear',['unit']],['lists',['log']],['models',['model']]]);
  expect(topicLinks(b,obj('list'))[0].items[0].item.id).toBe('log');
  expect(topicLinks(b,obj('unit'))).toEqual([]);
  const sections=categorySections(b,['guide','unit','event'].map(obj));
  expect(sections).toEqual({topics:[obj('guide')],entities:[obj('unit')],records:[obj('event')]});
  if(indexed)expect(topicLinks(b,obj('project')).find(g=>g.key==='stack')).toBeUndefined();
  const links=topicLinks(b,await fullObject(b,obj('project')));
  expect(links.find(g=>g.key==='stack')?.items.map(i=>i.item.id)).toEqual(['lang']);
  expect(links.find(g=>g.key==='subjects')?.items.map(i=>i.item.id)).toEqual(['candidate','tool','unknown-use']);
  b.invalid=true;
  expect(topicLinks(b,obj('guide'))).toEqual([]);
});
