import {combineNeighbors,nextLinks,eventRows,filterLinks,rolesOf,groupLinks} from '../src/brain/entity-view';
import {excerpt} from '../src/brain/graph-excerpt';
import {expect,test} from 'bun:test';
import {documentModel,tableWindow} from '../src/core/reader-content';
import {openBrain,fullObject,utf8} from '../src/brain/model';
import {fixtureSource,indexedFiles} from '../src/brain/fixture';
import {attributes,connections,mentions,neighborhood,occurrence,usage,usageRecords} from '../src/brain/entity-graph';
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

test('projects and works participate directly, keeping event history distinct',async()=>{
  const f=files();
  for(const [id,type,target] of [['tool','project','manual'],['manual','work','first']]){
    const m=JSON.parse(f['brain.json']);
    m.objects.push(id);
    f['brain.json']=JSON.stringify(m);
    f['objects/'+id+'/object.json']=JSON.stringify({...JSON.parse(f['objects/mention/object.json']),
      id,title:id,type,...(type==='work'?{data:{shelf:'technical',editions:[{id:'first',title:'First',chapters:[{id:'one',title:'First',object:'mention'}]}]}}:{}),relations:[edge('references',target)]});
  }
  const b=(await openBrain(fixtureSource(indexedFiles(f),'mixed')))!;
  expect(connections(b,b.objects.get('tool')!).links[0].item.id).toBe('manual');
  expect(connections(b,b.objects.get('manual')!).links.map(x=>x.item.id)).toEqual(['first','tool']);
  const item=connections(b,b.objects.get('first')!);
  expect(item.links.some(x=>x.item.id==='manual')).toBe(true);
  expect(item.history).toHaveLength(5);
});

test('long linked tables preserve last-row targets, header, filtering and cell limits',async()=>{
  const f=files();
  const titles=Array.from({length:800},(_,i)=>'Volume '+String(i).padStart(3,'0'));
  const text='| Title | Value |\n|---|---|\n'+titles.map(t=>'| '+t+' | sample |').join('\n');
  const bytes=utf8(text),sha=sha256(bytes);
  const key='objects/buy/object.json',raw=JSON.parse(f[key]);
  raw.relations.push(edge('brain:item','second'));
  raw.profiles[MENTIONS]=profile({anchors:titles.map((quote,i)=>({quote,sha256:sha,path:'body.md',target:i===799?'second':'first'}))});
  f[key]=JSON.stringify(raw);
  f['objects/buy/body.md']=text;
  const b=(await openBrain(fixtureSource(indexedFiles(f),'long-table')))!;
  const o=await fullObject(b,b.objects.get('buy')!);
  const spans=mentions(b,o,'body.md',bytes,text);
  expect(spans).toHaveLength(800);
  expect(await excerpt(b,o,'first',()=>true)).toBe('Title　Volume 000\nValue　sample');
  expect(await excerpt(b,o,'second',()=>true)).toBe('Title　Volume 799\nValue　sample');
  expect(await excerpt(b,o,'first',()=>false)).toBeUndefined();
  const result=documentModel(bytes,'markdown',spans);
  if(result.status!=='ready')throw Error('missing document');
  const table=result.document.blocks[0];
  if(table.kind!=='table')throw Error('missing table');
  expect(tableWindow(table.rows,'',0).rows.length).toBe(31);
  const last=tableWindow(table.rows,'',999);
  expect(last.pages).toBe(27);
  expect(last.rows[0]).toBe(table.rows[0]);
  expect(last.rows.at(-1)?.[0][0]).toMatchObject({text:'Volume 799',target:'second'});
  expect(tableWindow(table.rows,'volume 799',4).rows).toEqual([table.rows[0],table.rows[800]]);
  expect(tableWindow(table.rows,'absent',0).total).toBe(0);
  expect(documentModel(utf8('|a|b|c|d|\n|---|---|---|---|\n'+'|a|b|c|d|\n'.repeat(1000)),'markdown').status).toBe('size');
});

test('detail groups prioritize the subject and keep learning notes apart from project and book links',async()=>{
  const b=(await openBrain(fixtureSource(indexedFiles(files()),'sections')))!;
  const model=b.objects.get('model')!;
  const grouped=groupLinks(model,connections(b,model).links);
  expect(grouped.map(g=>[g.key,g.items.length])).toEqual([['devices',2]]);
  const subject=(kind:string)=>({...model,raw:{profiles:{[ENTITY]:profile({kind})}}});
  const rows=[subject('book'),{...b.objects.get('mention')!,type:'project'},
    {...b.objects.get('mention')!,tags:['learning']},subject('character'),
    {...subject('media-title'),tags:['source-title']},subject('media-title')]
    .map(item=>({item,roles:['references'],direction:'out' as const}));
  expect(groupLinks(subject('technology'),rows).map(x=>x.key).slice(0,3)).toEqual(['study','projects','books']);
  expect(groupLinks(subject('character'),rows).map(x=>x.key)).toContain('titles');
  expect(groupLinks(subject('character'),rows)[0].key).toBe('originals');
  expect(groupLinks(subject('organization'),rows).find(g=>g.key==='titles')?.items).toHaveLength(2);
  expect(groupLinks(subject('character'),[{...rows[4],direction:'in'}])[0].key).toBe('titles');
  const work={...model,type:'work',raw:{},tags:['source-work:Original']};
  const related={...rows[4],item:{...rows[4].item,aliases:['Original']}};
  expect(groupLinks(work,[related])[0].key).toBe('originals');
  expect(groupLinks(work,[rows[4]])[0].key).toBe('titles');
  expect(groupLinks(subject('unknown'),rows).flatMap(x=>x.items)).toHaveLength(rows.length);
});

test('roles distinguish direction, event kind and unknown dates; searches include normalized aliases',async()=>{
  const b=(await openBrain(fixtureSource(indexedFiles(files()),'roles')))!;
  const {history,links}=connections(b,b.objects.get('first')!);
  const pair=combineNeighbors([history[0],{item:history[0].item,direction:'out',roles:['references']}]);
  expect(pair).toHaveLength(1);
  expect(rolesOf(pair).has('out|references')).toBe(true);
  expect(rolesOf(pair).has('in|'+history[0].roles[0])).toBe(true);
  expect(eventRows(pair,'','out|references',false)).toHaveLength(1);
  expect([...rolesOf(history).keys()]).toEqual(['in|brain:instrument','in|brain:item']);
  expect(eventRows(history,'','',true).map(r=>r.item.id)).toEqual(['run-0','run-1','run-2','run-3','buy']);
  expect(eventRows(history,'purchase','in|brain:instrument',false)).toEqual([]);
  expect(eventRows(history,'run','in|brain:instrument',false)).toHaveLength(4);
  expect(filterLinks(links,'product-model','in|brain:instance-of','')).toEqual([]);
  expect(filterLinks(links,'product-model','out|brain:instance-of','ＭＯＤＥＬ')).toHaveLength(1);
  const aliased={...links[0],item:{...links[0].item,aliases:['古い名前']}};
  expect(filterLinks([aliased],'','','古い')).toHaveLength(1);
});

test('exploration follows each selected edge, excludes the route and does not read additional objects',async()=>{
  const reads:string[]=[];
  const b=(await openBrain(fixtureSource(indexedFiles(files()),'trail','trail',p=>reads.push(p))))!;
  const root=b.objects.get('run-0')!;
  const a=nextLinks(b,root,[]);
  expect(a.map(r=>r.item.id)).toEqual(['first']);
  const next=nextLinks(b,root,a);
  expect(next.some(r=>r.item.id===root.id)).toBe(false);
  const model=next.find(row=>row.item.id==='model')!;
  const third=nextLinks(b,root,[a[0],model]);
  expect(third.map(r=>r.item.id)).toEqual(['second']);
  expect(nextLinks(b,root,[a[0],model,third[0]])).toEqual([]);
  expect(reads).toEqual(['brain.json','index/all.json']);
  b.invalid=true;
  expect(nextLinks(b,root,a)).toEqual([]);
});
