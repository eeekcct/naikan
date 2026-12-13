import {expect,test,beforeEach} from 'bun:test';
import {createHash} from 'node:crypto';
import {fixture,indexedFiles,fixtureSource,engineeringSource,demoSource} from '../src/brain/fixture';
import {openBrain,fullObject,utf8,collection,search,parse} from '../src/brain/model';
import {sha256} from '../src/brain/hash';
import {clearIndexCache} from '../src/brain/index-cache';
import {defaultTabs,resolveTab} from '../src/brain/tabs';
import {projectionItems,projectionView} from '../src/brain/projections';
import {datasetView,rollup} from '../src/brain/dataset';
beforeEach(clearIndexCache);
test('exact SHA-256 bytes including BOM and CRLF',()=>{for(const text of ['', 'abc','\uFEFF日本語\r\n','a'.repeat(1000)]){const bytes=utf8(text);expect(sha256(bytes)).toBe(createHash('sha256').update(bytes).digest('hex'));}});
test('indexed startup never fetches objects, details lazy and coalesced',async()=>{const reads:string[]=[];const b=(await openBrain(fixtureSource(indexedFiles(fixture),'demo','a',p=>reads.push(p))))!;expect(reads).toEqual(['brain.json','index/all.json']);expect(search(b,'garden')[0].id).toBe('guide');const book=b.objects.get('book')!;expect(book.data.editions).toBeUndefined();const [a,c]=await Promise.all([fullObject(b,book),fullObject(b,book)]);expect(a.data.editions).toBeDefined();expect(a).toBe(c);expect(reads.filter(p=>p.endsWith('object.json'))).toEqual(['objects/book/object.json']);});
test('same repository and brain reuses unchanged shards; other brain does not',async()=>{const files=indexedFiles(fixture,16);await openBrain(fixtureSource(files,'repo-1','a'));const reads:string[]=[];await openBrain(fixtureSource(files,'repo-1','b',p=>reads.push(p)));expect(reads).toEqual(['brain.json']);const changed={...fixture};const o=JSON.parse(changed['objects/guide/object.json']);o.title='New title';o.revision++;changed['objects/guide/object.json']=JSON.stringify(o);const update:string[]=[];const b=(await openBrain(fixtureSource(indexedFiles(changed,16),'repo-1','c',p=>update.push(p))))!;expect(update.length).toBe(2);expect(b.objects.get('guide')?.title).toBe('New title');const other:string[]=[];await openBrain(fixtureSource(files,'repo-2','d',p=>other.push(p)));expect(other.length).toBeGreaterThan(1);});
test('corrupt shard and canonical bytes fail closed',async()=>{const files=indexedFiles(fixture);const corrupt={...files,'index/all.json':files['index/all.json']+' '};await expect(openBrain(fixtureSource(corrupt,'bad'))).rejects.toThrow();const b=(await openBrain(fixtureSource({...files,'objects/book/object.json':files['objects/book/object.json']+' '},'bad2')))!;await expect(fullObject(b,b.objects.get('book')!)).rejects.toThrow();});
test('more than 32 objects via index',async()=>{const files={...fixture},m=JSON.parse(files['brain.json']);for(let i=0;i<100;i++){const id='extra-'+i;m.objects.push(id);files['objects/'+id+'/object.json']=JSON.stringify({...JSON.parse(files['objects/notes/object.json']),id,title:'Sample '+i});}files['brain.json']=JSON.stringify(m);const reads:string[]=[];const b=(await openBrain(fixtureSource(indexedFiles(files),'large','x',p=>reads.push(p))))!;expect(b.objects.size).toBe(109);expect(reads.length).toBe(2);});
test('entry points switch per brain and projection independent of renderer',async()=>{const b=(await openBrain(demoSource()))!,e=(await openBrain(engineeringSource()))!;expect(defaultTabs(b).map(t=>t.label)).toEqual(['Books','Knowledge','Activity']);expect(defaultTabs(e).map(t=>t.label)).toEqual(['Architecture','Metrics','Notes']);const tab=defaultTabs(b)[2],target=resolveTab(b,tab)!;expect(target.projection).toBe('monthly-distance');const v=projectionView(target.object,target.projection!);const data=await datasetView(b,target.object,v);expect(rollup(data.rows,data.columns,v.aggregate).buckets.map(x=>x.value)).toEqual([7,6]);const lib=b.objects.get('library')!;expect(projectionItems(b,lib,{kind:'bookshelf',projection:'by-shelf'}).items.map(x=>x.id)).toEqual(['book']);expect(collection(b,lib).length).toBe(1);});

test('canonical mismatch invalidates snapshot',async()=>{const files=indexedFiles(fixture);const b=(await openBrain(fixtureSource({...files,'objects/book/object.json':files['objects/book/object.json']+' '},'bad3')))!;let called=0;b.onInvalid=()=>called++;await expect(fullObject(b,b.objects.get('book')!)).rejects.toThrow();expect(b.invalid).toBe(true);expect(called).toBe(1);await expect(fullObject(b,b.objects.get('guide')!)).rejects.toThrow();});

test('indexed source requires exact bytes, not reconstructed text',async()=>{const src=fixtureSource(indexedFiles(fixture));delete src.readBytes;await expect(openBrain(src)).rejects.toThrow('exact bytes');});
test('bounded full-object cache and verified data after eviction',async()=>{const files={...fixture},m=JSON.parse(files['brain.json']);for(let i=0;i<70;i++){const id='extra-'+i;m.objects.push(id);files['objects/'+id+'/object.json']=JSON.stringify({...JSON.parse(files['objects/notes/object.json']),id});}files['brain.json']=JSON.stringify(m);const b=(await openBrain(fixtureSource(indexedFiles(files),'cache-budget')))!;for(const o of b.objects.values())await fullObject(b,o);expect(b.full.size).toBeLessThanOrEqual(64);expect(b.fullBytes).toBeLessThanOrEqual(8*1024*1024);expect((await fullObject(b,b.objects.get('guide')!)).id).toBe('guide');});
test('deeply nested metadata is rejected before recursive comparison',()=>{expect(()=>parse('{"a":'+ '['.repeat(70)+'0'+']'.repeat(70)+'}')).toThrow('complex');});

test('clearing the index cache invalidates in-flight reuse writes',async()=>{
 const files=indexedFiles(fixture),reads:string[]=[];
 const source=fixtureSource(files,'repo-9','old');const read=source.readBytes!;
 let release!:()=>void,started!:()=>void;
 const gate=new Promise<void>(resolve=>{release=resolve;});
 const entered=new Promise<void>(resolve=>{started=resolve;});
 source.readBytes=async path=>{started();await gate;return read(path);};
 const pending=openBrain(source);await entered;
 clearIndexCache();release();await pending;
 await openBrain(fixtureSource(files,'repo-9','new',p=>reads.push(p)));
 expect(reads).toEqual(['brain.json','index/all.json']);
});
