import {describe,expect,test} from 'bun:test';
import {demoSource,fixture} from '../src/brain/fixture';
import {canonical,collection,current,openBrain,parse,search,safePath,type Source} from '../src/brain/model';
import {datasetView,metric,rollup} from '../src/brain/dataset';
function source(changes:Record<string,string>):Source{const files={...fixture,...changes};return {key:'test',label:'test',paths:Object.keys(files),async read(p){if(!(p in files))throw Error('missing');return files[p];}};}
describe('Brain reader',()=>{
 test('manifest, redirect, search, home',async()=>{const b=(await openBrain(demoSource()))!;expect(b.objects.size).toBe(9);expect(canonical(b,'old-guide')?.id).toBe('guide');expect(search(b,'garden')[0].id).toBe('guide');expect(b.home).toEqual(['home','learning','library','activity']);});
 test('collection and dataset',async()=>{const b=(await openBrain(demoSource()))!,o=b.objects.get('activity')!;expect(collection(b,o).map(x=>x.id)).toEqual(['measurements']);const r=await datasetView(b,o,{kind:'metric',dataset:'measurements'});expect(metric(r.rows,r.columns,'value','sum').value).toBe(13);expect(rollup(r.rows,r.columns,{time_field:'time',interval:'month',timezone:'UTC',field:'value',operation:'sum'}).buckets.map(x=>x.value)).toEqual([7,6]);});
 test('reject duplicate keys and traversal',()=>{expect(()=>parse('{"a":1,"a":2}')).toThrow();expect(safePath('../body.md')).toBe(false);expect(safePath('foo\\bar')).toBe(false);});
 test('reject unsupported protocol',async()=>{const m=JSON.parse(fixture['brain.json']);m.version='future';await expect(openBrain(source({'brain.json':JSON.stringify(m)}))).rejects.toThrow();});
 test('ordinary repository fallback',async()=>{expect(await openBrain({key:'ordinary',label:'ordinary',paths:['README.md'],read:async()=>''})).toBeNull();});
 test('stale source',async()=>{const p='objects/guide/object.json',o=JSON.parse(fixture[p]);o.derivation={sources:[{object:'notes',revision:2}]};const b=(await openBrain(source({[p]:JSON.stringify(o)})))!;expect(current(b,b.objects.get('guide')!)).toBe(false);});
 test('null and overflow',()=>{const cols=[{name:'x',type:'number',unit:'km'}];expect(metric([['']],cols,'x','sum').value).toBeNull();expect(()=>metric([['1e308'],['1e308']],cols,'x','sum')).toThrow();});
});
