import {expect,test} from 'bun:test';
import {bodySearch} from '../src/brain/body-search';
import {openBrain} from '../src/brain/model';
import {demoSource} from '../src/brain/fixture';
test('matches text rather than metadata and reports coverage',async()=>{
 const b=(await openBrain(demoSource()))!,signal=new AbortController().signal;
 const r=await bodySearch(b,'lanterns',signal);expect(r.items.map(x=>x.id)).toContain('chapter');expect(r.checked).toBeGreaterThan(0);
 b.source.acquiredPaths=()=>[];const partial=await bodySearch(b,'lanterns',signal);expect(partial.items).toEqual([]);expect(partial.partial).toBe(true);
});
test('canceled search fails without returning results',async()=>{const b=(await openBrain(demoSource()))!,c=new AbortController();c.abort();await expect(bodySearch(b,'note',c.signal)).rejects.toThrow('canceled');});

test('private body search rejects before reading even with acquired paths',async()=>{const b=(await openBrain(demoSource()))!;b.source.private=true;b.source.acquiredPaths=()=>['objects/guide/body.md'];await expect(bodySearch(b,'garden',new AbortController().signal)).rejects.toThrow('private sources');});
test('offline search restricts attempts to files in the snapshot',async()=>{const b=(await openBrain(demoSource()))!;b.source.key='offline:owner/repo@'+'a'.repeat(40);b.source.paths=['objects/chapter/body.md'];const r=await bodySearch(b,'lanterns',new AbortController().signal);expect(r.attempted).toBe(1);expect(r.items.map(x=>x.id)).toEqual(['chapter']);expect(r.partial).toBe(true);});
