import {expect,test} from 'bun:test';
import {openBrain} from '../src/brain/model';
import {demoSource} from '../src/brain/fixture';
import {decodeTabs,defaultTabs,resolveTab,scope,shelfDestination} from '../src/brain/tabs';
test('tab preferences use stable IDs and resolve redirects',async()=>{const b=(await openBrain(demoSource()))!;const t={target:'old-guide',label:'Guide',icon:'document' as const};expect(resolveTab(b,t)?.object.id).toBe('guide');expect(scope(b)).toBe('demo.synthetic-library');expect(defaultTabs(b).length).toBe(3);});
test('missing target and missing view do not silently change',async()=>{const b=(await openBrain(demoSource()))!;expect(resolveTab(b,{target:'library',view:'missing',label:'Books',icon:'book'})).toBeNull();expect(resolveTab(b,{target:'missing',label:'Books',icon:'book'})).toBeNull();});
test('tab settings bounds and duplicate targets',()=>{const t={target:'library',label:'Books',icon:'book'};expect(decodeTabs(JSON.stringify([t,t]))).toBeNull();expect(decodeTabs('[]')).toEqual([]);expect(decodeTabs(JSON.stringify([{...t,label:''}]))).toBeNull();});

test('reader finds a real bookshelf even if renamed or unpinned and skips missing targets',async()=>{
 const b=(await openBrain(demoSource()))!;
 const shelf={target:'library',view:'books',label:'Custom',icon:'folder' as const};
 const decoy={target:'book',label:'Book',icon:'book' as const};
 expect(shelfDestination(b,[decoy,{...shelf,view:'missing'},shelf])).toBe(shelf);
 expect(shelfDestination(b,[decoy,{...shelf,view:'list'}])?.entry).toBe('reading');
 expect(shelfDestination({...b,entryPoints:[]},[decoy])).toBeUndefined();
});
