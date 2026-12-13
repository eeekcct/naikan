import {expect,test} from 'bun:test';
import {slotStore,type SlotIO} from '../src/brain/offline-slot-store';
test('two-slot publication preserves old copy on failed pointer update and clear deletes both',async()=>{
 let pointer:string|null=null,fail=false;const slots=new Map<number,string>();
 const io:SlotIO={async readPointer(){return pointer;},async writePointer(v){if(fail)throw Error('write failed');pointer=v;},async clearPointer(){pointer=null;},async readSlot(s){return slots.get(s)??null;},async writeSlot(s,v){slots.set(s,v);},async deleteSlot(s){slots.delete(s);}};
 const store=slotStore(io);await store.replace('repo-1','old');fail=true;await expect(store.replace('repo-2','new')).rejects.toThrow();expect(await store.read('repo-1')).toBe('old');expect(await store.read('repo-2')).toBeNull();fail=false;await store.replace('repo-2','new');expect(await store.read('repo-2')).toBe('new');await store.clear();expect(slots.size).toBe(0);expect(await store.read('repo-2')).toBeNull();
});
