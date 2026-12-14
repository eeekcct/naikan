import {expect,mock,test} from 'bun:test';

const files=new Set<string>();
const settings=new Map<string,string>();
let blocked:string|undefined;
mock.module('expo-file-system',()=>({
 Paths:{document:'documents'},
 File:class {
  constructor(readonly directory:string,readonly name:string){}
  get exists(){return files.has(this.name);}
  delete(){if(this.name===blocked)throw Error('Cannot delete');files.delete(this.name);}
 },
}));
mock.module('expo-secure-store',()=>({
 getItemAsync:async(key:string)=>settings.get(key)??null,
 deleteItemAsync:async(key:string)=>{settings.delete(key);},
}));

test('upgrade cleanup never opens an old copy and removes only the five slots, pointer and registry',async()=>{
 const {hasLegacyCopies,deleteLegacyCopies}=await import('../src/brain/source-storage.native');
 files.clear();settings.clear();blocked=undefined;
 files.add('unrelated.json');
 const retained=['naikan.github.client-id.v1','naikan.github.account.v1','naikan.reading.example','naikan.tabs.example'];
 for(const key of retained)settings.set(key,'keep');
 expect(await hasLegacyCopies()).toBe(false);
 settings.set('naikan.sources.v1','old registration');
 expect(await hasLegacyCopies()).toBe(true);
 settings.set('naikan.offline.pointer.v1','broken pointer');
 for(let i=0;i<5;i++)files.add('naikan-public-offline-'+i+'.json');
 expect(await hasLegacyCopies()).toBe(true);
 expect(files.size).toBe(6);
 await deleteLegacyCopies();
 expect([...files]).toEqual(['unrelated.json']);
 expect([...settings.keys()]).toEqual(retained);
 expect(await hasLegacyCopies()).toBe(false);
});

test('orphaned slots remain discoverable after a failed cleanup and can be retried',async()=>{
 const {hasLegacyCopies,deleteLegacyCopies}=await import('../src/brain/source-storage.native');
 files.clear();settings.clear();
 blocked='naikan-public-offline-4.json';
 files.add(blocked);
 await expect(deleteLegacyCopies()).rejects.toThrow('Cannot delete');
 expect(await hasLegacyCopies()).toBe(true);
 blocked=undefined;
 await deleteLegacyCopies();
 expect(await hasLegacyCopies()).toBe(false);
});
