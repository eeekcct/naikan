import {expect,test} from 'bun:test';
import {recordTabHistory,MAX_HISTORY,validHistoryTab} from '../src/brain/tab-history';
test('tab histories are separate, deduplicated, and bounded',()=>{
 let h=recordTabHistory(new Map(),'home','guide');h=recordTabHistory(h,'entry:reading','book');h=recordTabHistory(h,'home','notes');h=recordTabHistory(h,'home','guide');
 expect(h.get('home')).toEqual(['guide','notes']);expect(h.get('entry:reading')).toEqual(['book']);expect(recordTabHistory(h,'bad tab','guide')).toBe(h);
 for(let i=0;i<30;i++)h=recordTabHistory(h,'home','item-'+i);
 expect(h.get('home')?.length).toBe(MAX_HISTORY);expect(h.get('entry:reading')).toEqual(['book']);expect(validHistoryTab('entry:reading')).toBe(true);
});
