import {test,expect} from 'bun:test';
import {hierarchy} from '../src/brain/hierarchy';
import {openBrain,type Obj} from '../src/brain/model';
import {demoSource} from '../src/brain/fixture';
async function setup(){const b=(await openBrain(demoSource()))!;const make=(id:string,parents:string[]):Obj=>({...b.objects.get('guide')!,id,title:id,relations:parents.map(target=>({type:'part_of',target}))});return {b,make};}
test('selected DAG roots and repeat links, without duplicating objects',async()=>{const {b,make}=await setup();const items=[make('a',[]),make('b',[]),make('c',['a','b']),make('d',['c','outside'])];for(const o of items)b.objects.set(o.id,o);const h=hierarchy(b,items);expect(h.roots).toBe(2);expect(h.unique).toBe(4);expect(h.rows.map(r=>[r.object.id,r.depth,r.kind])).toEqual([['a',0,'node'],['c',1,'node'],['d',2,'node'],['b',0,'node'],['c',1,'link']]);});
test('rootless cycle terminates and is disclosed',async()=>{const {b,make}=await setup();const items=[make('a',['b']),make('b',['a'])];for(const o of items)b.objects.set(o.id,o);const h=hierarchy(b,items);expect(h.roots).toBe(0);expect(h.detached).toBe(1);expect(h.cycles).toBe(1);expect(h.unique).toBe(2);expect(h.rows.at(-1)?.kind).toBe('cycle');});
test('bounded depth and rows are explicit',async()=>{const {b,make}=await setup();const items=Array.from({length:20},(_,i)=>make('node-'+i,i?['node-'+(i-1)]:[]));for(const o of items)b.objects.set(o.id,o);const h=hierarchy(b,items,5,2);expect(h.limited).toBe(true);expect(h.rows.length).toBeLessThanOrEqual(5);expect(h.rows.every(r=>r.depth<=2)).toBe(true);});
