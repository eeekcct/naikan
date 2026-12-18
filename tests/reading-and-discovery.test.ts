import {expect,test} from 'bun:test';
import {demoSource} from '../src/brain/fixture';
import {openBrain} from '../src/brain/model';
import {defaultTabs,resolveTab} from '../src/brain/tabs';
import {sessionLayout} from '../src/brain/session-layout';
import {syncedContent,newestFirst} from '../src/brain/updates';
import {chapterPage,chooseEdition} from '../src/brain/book-contents';

const load = async () => (await openBrain({...demoSource(),identity:'repo-1',sessionOnly:true}))!;

test('layout choices survive a sync, honor renames, and end with the session', async()=>{
  const a=await load(), b=await load();
  const controller=new AbortController();
  const layout=sessionLayout(controller.signal);
  expect(layout.tabs(a)).toBeNull();
  const [books,,activity]=defaultTabs(a);
  layout.saveTabs(a,[{...activity,label:'My chart'},books]);
  layout.saveHome(['recent','stats']);
  b.entryPoints![0].label='New shelf';
  expect(layout.tabs(b)?.map(item=>item.label)).toEqual(['My chart','New shelf']);
  expect(layout.home()).toEqual(['recent','stats']);
  b.entryPoints=[];
  expect(resolveTab(b,layout.tabs(b)![1])).toBeNull();
  layout.saveTabs(a,null);
  expect(layout.tabs(b)).toBeNull();
  layout.saveTabs(a,[]);
  expect(layout.tabs(b)).toEqual([]);
  controller.abort();
  layout.saveTabs(a,[books]);
  layout.saveHome(['recent']);
  expect(layout.tabs(b)).toBeNull();
  expect(layout.home()).toBeNull();
});

test('sync reports only visible new and changed content with no old snapshots or reads',async()=>{
  const a=await load(), b=await load();
  expect(syncedContent(a,b)?.ids.size).toBe(0);
  const book=b.objects.get('book')!;
  const entry=b.index!.get('book')!;
  b.index!.set('book',{...entry,sha256:'b'.repeat(64)});
  b.objects.set('guide',{...b.objects.get('guide')!,revision:55});
  b.objects.set('new',{...book,id:'new'});
  b.objects.set('inactive',{...book,id:'inactive',status:'archived'});
  b.objects.set('nav',{...book,id:'nav',type:'page'});
  b.objects.delete('notes');
  expect(syncedContent(a,b)).toEqual({added:1,updated:2,ids:new Set(['new','guide','book'])});
  expect(b.full.size).toBe(0);
  expect(syncedContent(a,{...b,id:'other'})).toBeUndefined();
  expect(syncedContent(a,{...b,source:{...b.source,identity:'repo-2'}})).toBeUndefined();
  expect(syncedContent(a,{...b,invalid:true})).toBeUndefined();
});

test('updates have a stable tie break and keep undated entries last',async()=>{
  const b=await load(),a=b.objects.get('book')!,z=b.objects.get('notes')!;
  expect(newestFirst(2,1,a,z)).toBeLessThan(0);
  expect(newestFirst(2,2,a,z)).toBeLessThan(0);
  expect(newestFirst(NaN,2,a,z)).toBeGreaterThan(0);
});

test('selected edition wins over a different saved edition',()=>{
  const editions=[{id:'one'},{id:'two'}];
  expect(chooseEdition(editions,'','two')?.id).toBe('two');
  expect(chooseEdition(editions,'one','two')?.id).toBe('one');
  expect(chooseEdition(editions,'','missing')?.id).toBe('one');
  expect(chooseEdition([],'')).toBeUndefined();
});

test('long tables of contents open on the current chapter and keep the original numbers',()=>{
  const chapters=Array.from({length:1704},(_,i)=>({id:'ch-'+i,title:i===100?'Sea　wind':'Opening'}));
  const last=chapterPage(chapters,'',undefined,'ch-1703');
  expect(last.page).toBe(42);
  expect(last.visible.at(-1)?.number).toBe(1704);
  expect(chapterPage(chapters,'',0,'ch-1703').visible).toHaveLength(40);
  expect(chapterPage(chapters,'ＳＥＡ wind').visible[0].number).toBe(101);
  expect(chapterPage(chapters,'１７０４').visible[0].number).toBe(1704);
  expect(chapterPage(chapters,'none').count).toBe(0);
});
