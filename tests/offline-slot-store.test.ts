import {expect,test} from 'bun:test';
import {slotStore,type SlotIO} from '../src/brain/offline-slot-store';
function harness(initial:string|null=null){
 let pointer=initial,fail=false;const slots=new Map<number,string>();
 const io:SlotIO={async readPointer(){return pointer;},async writePointer(v){if(fail)throw Error('write failed');pointer=v;},async clearPointer(){pointer=null;},async readSlot(s){return slots.get(s)??null;},async writeSlot(s,v){slots.set(s,v);},async deleteSlot(s){slots.delete(s);}};
 return {store:slotStore(io),slots,fail:(v:boolean)=>{fail=v;}};
}
test('independent copies, bounded capacity and failed replacement',async()=>{
 const h=harness(),s=h.store;
 for(let i=1;i<=4;i++)await s.replace('repo-'+i,'v'+i);
 await expect(s.replace('repo-5','extra')).rejects.toThrow();h.fail(true);await expect(s.replace('repo-1','new')).rejects.toThrow();expect(await s.read('repo-1')).toBe('v1');h.fail(false);await s.replace('repo-1','new');expect(await s.read('repo-1')).toBe('new');expect(await s.read('repo-2')).toBe('v2');
 await s.remove('repo-1');expect(await s.read('repo-1')).toBeNull();expect(await s.read('repo-2')).toBe('v2');await s.clear();expect(h.slots.size).toBe(0);
});
test('migrate legacy pointer without losing existing copy',async()=>{
 const h=harness(JSON.stringify({identity:'repo-1',slot:0}));h.slots.set(0,'legacy');expect(await h.store.read('repo-1')).toBe('legacy');await h.store.replace('repo-2','next');expect(await h.store.read('repo-1')).toBe('legacy');expect(await h.store.read('repo-2')).toBe('next');
});

test('usage reports only published copies, without reading content',async()=>{
 let pointer:string|null=null;const slots=new Map<number,string>();let reads=0;
 const io:SlotIO={async readPointer(){return pointer;},async writePointer(v){pointer=v;},async clearPointer(){pointer=null;},async readSlot(s){reads++;return slots.get(s)??null;},async sizeSlot(s){return slots.get(s)?.length??null;},async writeSlot(s,v){slots.set(s,v);},async deleteSlot(s){slots.delete(s);}};
 const store=slotStore(io);await store.replace('repo-1','abc');await store.replace('repo-2','12345');const prior=reads;expect(await store.usage()).toEqual([{identity:'repo-1',bytes:3},{identity:'repo-2',bytes:5}]);expect(reads).toBe(prior);await store.remove('repo-1');expect(await store.usage()).toEqual([{identity:'repo-2',bytes:5}]);
});
