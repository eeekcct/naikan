import {expect,test} from 'bun:test';
import {taxonomyFiles,taxonomyCases} from './fixtures/taxonomy';
import {fixtureSource,indexedFiles} from '../src/brain/fixture';
import {openBrain,fullObject,utf8} from '../src/brain/model';
import {objectProjection} from '../src/brain/projections';
import {sha256} from '../src/brain/hash';
import {resolveTab} from '../src/brain/tabs';
import {resultCategory} from '../src/brain/taxonomy';
// JSON fixture mutation only.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
function edit(files:Record<string,string>,path:string,fn:(o:any)=>void){const o=JSON.parse(files[path]);fn(o);return {...files,[path]:JSON.stringify(o)};}
test('search category labels skip malformed derivations without fetching objects',async()=>{
 const reads:string[]=[];
 const files=edit(taxonomyFiles,'objects/database-category/object.json',o=>o.derivation={});
 const b=(await openBrain(fixtureSource(indexedFiles(files),'search','search',p=>reads.push(p))))!;
 const note=b.objects.get('note-a')!;
 expect(resultCategory(b,note)).toBe('Storage');
 expect(resultCategory(b,{...note,raw:{...note.raw,derivation:{}}})).toBeUndefined();
 expect(reads).toEqual(['brain.json','index/all.json']);
});
test('reference taxonomy projections match without object reads',async()=>{for(const c of taxonomyCases){const files=edit(taxonomyFiles,'objects/library/object.json',o=>o.data.query=c.query),reads:string[]=[];const b=(await openBrain(fixtureSource(indexedFiles(files),'taxonomy',c.id,p=>reads.push(p))))!;expect(objectProjection(b,b.objects.get('library')!,'by-category')).toEqual(c.expected);expect(reads).toEqual(['brain.json','index/all.json']);}});
test('unindexed and lazy canonical verification',async()=>{const b=(await openBrain(fixtureSource(taxonomyFiles,'raw')))!;expect(b.taxonomy.ids(b.objects.get('note-a')!)).toEqual(['database-category','storage-category']);const i=(await openBrain(fixtureSource(indexedFiles(taxonomyFiles),'indexed')))!;expect((await fullObject(i,i.objects.get('storage-category')!)).id).toBe('storage-category');});
test('reject missing required feature and unknown feature',async()=>{for(const value of [[],['future:feature']]){const files=edit(taxonomyFiles,'brain.json',o=>o.required_features=value);await expect(openBrain(fixtureSource(indexedFiles(files),'bad-feature'))).rejects.toThrow();}});
test('reject dangling assignment and category cycles',async()=>{const a=edit(taxonomyFiles,'objects/note-a/object.json',o=>o.classifications=['note-b']);await expect(openBrain(fixtureSource(indexedFiles(a),'bad-target'))).rejects.toThrow('not a category');const b=edit(taxonomyFiles,'objects/technology/object.json',o=>o.relations=[{type:'part_of',target:'storage-category'}]);await expect(openBrain(fixtureSource(indexedFiles(b),'bad-cycle'))).rejects.toThrow('cycle');});
test('old descriptive taxonomy profile does not become category',async()=>{const files=edit(taxonomyFiles,'objects/library/object.json',o=>o.profiles={'brain:taxonomy':{version:1,data:{}}});const b=(await openBrain(fixtureSource(indexedFiles(files),'descriptive')))!;expect(b.taxonomy.categories.has('library')).toBe(false);await fullObject(b,b.objects.get('library')!);});
test('classification edits refresh only changed shard',async()=>{const reads:string[]=[];const a=(await openBrain(fixtureSource(indexedFiles(taxonomyFiles,16),'tax-reuse','one')))!;const next=edit(taxonomyFiles,'objects/storage-category/object.json',o=>{o.title='Renamed';o.revision++});const b=(await openBrain(fixtureSource(indexedFiles(next,16),'tax-reuse','two',p=>reads.push(p))))!;expect(reads.length).toBe(2);expect(b.taxonomy.categories.get('storage-category')?.title).toBe('Renamed');expect(b.taxonomy.ids(b.objects.get('note-a')!)).toEqual(a.taxonomy.ids(a.objects.get('note-a')!));});

test('reject noncanonical index metadata even with matching shard hash',async()=>{let files=indexedFiles(taxonomyFiles);files=edit(files,'index/all.json',o=>{o.entries.find((e:{metadata:{id:string}})=>e.metadata.id==='note-a').metadata.extensions={'example:opaque':1};});const bytes=utf8(files['index/all.json']);files=edit(files,'brain.json',o=>{o.index.shards[0].sha256=sha256(bytes);o.index.shards[0].size=bytes.length;});await expect(openBrain(fixtureSource(files,'extra-index'))).rejects.toThrow('Invalid index metadata projection');});
test('category tab resolves a merged identity and overlapping results stay unique',async()=>{const b=(await openBrain(fixtureSource(indexedFiles(taxonomyFiles),'tab-test')))!;expect(resolveTab(b,{target:'legacy-storage',label:'Storage',icon:'folder'})?.object.id).toBe('storage-category');const result=objectProjection(b,b.objects.get('library')!,'by-category');expect(result.items.length).toBe(3);expect(result.groups?.reduce((n,g)=>n+g.ids.length,0)).toBe(4);});
test('invalid category query and projection limit are not empty results',async()=>{const invalid=edit(taxonomyFiles,'objects/library/object.json',o=>o.data.query={categories_all:['absent']});const opened=(await openBrain(fixtureSource(indexedFiles(invalid),'bad-query')))!;expect(opened.taxonomy.missingFilters.has('library')).toBeTrue();expect(()=>opened.taxonomy.select({categories_all:['absent']})).toThrow();const limit=edit(taxonomyFiles,'objects/library/object.json',o=>o.data.projections[0].limit=0);const b=(await openBrain(fixtureSource(indexedFiles(limit),'bad-limit')))!;expect(()=>objectProjection(b,b.objects.get('library')!,'by-category')).toThrow('Invalid projection limit');});
