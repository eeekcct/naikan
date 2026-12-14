import {expect,test} from 'bun:test';
import {fixtureSource,indexedFiles} from '../src/brain/fixture';
import {openBrain,fullObject,content,parse,search,utf8} from '../src/brain/model';
import {sha256} from '../src/brain/hash';
import {readChapter,workLabels} from '../src/brain/chapters';
import {dataTable} from '../src/brain/dataset';
import {chapterPosition,resolvePosition} from '../src/brain/reading-position';
import {compareInstants} from '../src/brain/instant';
import {CHAPTERS,ROOTS,PAGING,PARTS} from '../src/brain/storage';

type Files=Record<string,string>;
const digest=(text:string)=>({size:utf8(text).length,sha256:sha256(utf8(text))});
const base={protocol:'brain',version:'0.1.0-draft',id:'test',title:'Test'};
const object={revision:1,status:'active',created_at:'2026-01-01T00:00:00Z',updated_at:'2026-01-01T00:00:00Z'};
const a='始発🚢\r\n',z='港に着いた。\n';
const path='chapters/pier.md', file='works/w/'+path;
const manifest={...base,objects:['w'],tombstones:['retired'],object_roots:{w:'works'},required_features:[ROOTS,CHAPTERS]};
function library(){
  const work={...object,id:'w',title:'Harbour',type:'work',tags:['source-work:North:Pier','lead:灯'],
    data:{editions:[{id:'first',title:'First',chapters:[
      {id:'a',title:'A',path,offset:0,length:utf8(a).length},
      {id:'z',title:'Z',path,offset:utf8(a).length,length:utf8(z).length}]}]},
    content:[{path,media_type:'text/markdown',role:'chapter',...digest(a+z)}]};
  return {'brain.json':JSON.stringify(manifest),'works/w/object.json':JSON.stringify(work),[file]:a+z};
}

test('mapped work labels are discoverable before lazy mixed-width chapter reads',async()=>{
  const reads:string[]=[];
  const files=indexedFiles(library());
  const b=(await openBrain(fixtureSource(files,'demo','first',p=>reads.push(p))))!;
  const item=search(b,'灯')[0];
  expect(item.content).toEqual([]);
  expect(workLabels([...item.tags,'lead: ?','Lead:X'])).toEqual({sources:['North:Pier'],leads:['灯'],other:['lead: ?','Lead:X']});
  expect(reads).toHaveLength(2);
  const w=await fullObject(b,item);
  expect(await readChapter(b,w,'first','z')).toBe(z);
  expect(await readChapter(b,w,'first','a')).toBe(a);
  expect(reads.some(p=>p.startsWith('objects/'))).toBe(false);
  const pos=chapterPosition(b,w,'first','z')!;
  expect(resolvePosition(b,w,pos).kind).toBe('ready');
  expect(resolvePosition(b,w,{...pos,object:'retired'})).toEqual({kind:'changed',position:pos});
  await expect(content(b,w,w.content[0])).rejects.toThrow();
  files[file]=a+'not the selected chapter';
  await expect(readChapter(b,w,'first','a')).rejects.toThrow('integrity');
});

test('bad roots, missing features, ranges and stale default copies fail closed',async()=>{
  const files:Files=library();
  for(const changes of [{required_features:[ROOTS]},{required_features:[CHAPTERS]},
    {object_roots:{w:'../bad'}},{object_roots:{w:'index'}},{object_roots:{wrong:'works'}}]){
    await expect(openBrain(fixtureSource({...files,'brain.json':JSON.stringify({...manifest,...changes})}))).rejects.toThrow();
  }
  const raw=JSON.parse(files['works/w/object.json']);
  raw.data.editions[0].chapters[1].offset--;
  files['works/w/object.json']=JSON.stringify(raw);
  await expect(openBrain(fixtureSource(files))).rejects.toThrow('overlap');
  files['objects/w/object.json']=library()['works/w/object.json'];
  delete files['works/w/object.json'];
  await expect(openBrain(fixtureSource(files))).rejects.toThrow();
});

test('reject a range boundary inside a UTF-8 character',async()=>{
  const files=library(), w=JSON.parse(files['works/w/object.json']);
  const [first,last]=w.data.editions[0].chapters;
  first.length=1;last.offset=1;last.length=utf8(a+z).length-1;
  files['works/w/object.json']=JSON.stringify(w);
  const b=(await openBrain(fixtureSource(files)))!;
  await expect(readChapter(b,b.objects.get('w')!,'first','z')).rejects.toThrow('UTF-8');
});

function page(files:Files,record:unknown,count:number){
  const text=JSON.stringify(record),ref={...digest(text),count};
  files['_pages/'+ref.sha256.slice(0,2)+'/'+ref.sha256+'.json']=text;
  return ref;
}
function measurements(paged:boolean) {
  const files:Files={};
  const parts=['name,n\n"a\nb",1\n','name,n\nc,2\n'].map((csv,i)=>{
    const path=i+'.csv';
    files['objects/d/'+path]=csv;
    return {path,...digest(csv),rows:1};
  });
  const columns=[{name:'name',type:'string'},{name:'n',type:'integer'}];
  const content=parts.map(p=>({path:p.path,role:'primary',media_type:'text/csv'}));
  const dataset={...object,type:'dataset',id:'d',title:'Data'};
  if(!paged){
    files['brain.json']=JSON.stringify({...base,objects:['d'],required_features:[PARTS]});
    files['objects/d/object.json']=JSON.stringify({...dataset,content,data:{columns,parts}});
  }else{
    const leaves=parts.map((p,position)=>page(files,{kind:'parts',items:[{...p,position}]},1));
    const part_tree=page(files,{kind:'parts',children:leaves},2);
    const raw=JSON.stringify({...dataset,content:[],data:{columns,part_tree}});
    files['objects/d/object.json']=raw;
    const leaf=page(files,{kind:'members',items:[{id:'d',...digest(raw)}]},1);
    const members=page(files,{kind:'members',children:{[digest('d').sha256[0]]:leaf}},1);
    const catalogs=page(files,{kind:'catalogs',items:[]},0);
    files['brain.json']=JSON.stringify({...base,required_features:[PARTS,PAGING],pages:{members,catalogs}});
  }
  return files;
}

for (const paged of [false,true]) test('logical CSV windows and full validation, paging='+paged,async()=>{
  const files=measurements(paged),reads:string[]=[];
  const b=(await openBrain(fixtureSource(files,'sample','parts',p=>reads.push(p))))!;
  const d=b.objects.get('d')!;
  const result=await dataTable(b,d,{offset:1,limit:1});
  expect(result.rows).toEqual([['c','2']]);
  expect(result.total).toBe(2);
  expect(result.nextOffset).toBeNull();
  expect(reads.filter(x=>x.endsWith('.csv'))).toEqual(['objects/d/1.csv']);
  expect((await dataTable(b,d)).rows).toEqual([['a\nb','1'],['c','2']]);
  files['objects/d/0.csv']+='x,3\n';
  await expect(dataTable(b,d)).rejects.toThrow('integrity');
});

test('paged snapshots reject bad paths, digest, counts and mixed bindings',async()=>{
  const files=measurements(true),m=JSON.parse(files['brain.json']);
  const load=()=>openBrain(fixtureSource(files));
  files['brain.json']=JSON.stringify({...m,objects:[]});
  await expect(load()).rejects.toThrow();
  m.pages.members.count=0;
  files['brain.json']=JSON.stringify(m);
  await expect(load()).rejects.toThrow('count');
  m.pages.members=page(files,{kind:'members',children:{x:m.pages.members}},1);
  files['brain.json']=JSON.stringify(m);
  await expect(load()).rejects.toThrow('branch');
  const broken=measurements(true);
  broken['objects/d/object.json']+=' ';
  await expect(openBrain(fixtureSource(broken))).rejects.toThrow('integrity');
});

test('retain sub-millisecond ordering, reject lossy JSON values',()=>{
  expect(compareInstants('2026-01-01T00:00:00.000011Z','2026-01-01T09:00:00.000010+09:00')).toBeGreaterThan(0);
  expect(compareInstants('2026-01-01T00:00:00.100Z','2026-01-01T00:00:00.1Z')).toBe(0);
  expect(()=>parse('{"n":9007199254740993}')).toThrow();
  expect(()=>parse('{"n":1.0000000000000001}')).toThrow();
  expect(parse('{"n":1.23e-7}').n).toBe(1.23e-7);
});
