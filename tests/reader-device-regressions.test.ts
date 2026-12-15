import {expect,test} from 'bun:test';
import {verticalTitle} from '../src/brain/chapters';
import {chapterBlocks,documentModel,titleOffset} from '../src/core/reader-content';
import {utf8,openBrain} from '../src/brain/model';
import {demoSource} from '../src/brain/fixture';
import {timelineRows,formatTimelineDate} from '../src/brain/timeline';
test('GFM table preserves alignment, formatting, escaped pipes and normal paragraphs',()=>{
 const r=documentModel(utf8('Before\n\n| Name | Count |\n| :--- | ---: |\n| **A** | 13 |\n| x\\|y | `code` |\n\nAfter'),'markdown');expect(r.status).toBe('ready');if(r.status!=='ready')return;
 expect(r.document.blocks.map(b=>b.kind)).toEqual(['paragraph','table','paragraph']);expect(r.document.paragraphs.map(p=>p.text)).toEqual(['Before','After']);
 const table=r.document.blocks[1];if(table.kind!=='table')throw Error('Missing table');expect(table.align).toEqual(['left','right']);expect(table.rows[1][0][0]).toMatchObject({kind:'strong'});expect(table.rows[2][0][0]).toMatchObject({kind:'text',text:'x|y'});expect(table.rows[2][1][0]).toMatchObject({kind:'code',text:'code'});
});
test('oversized Markdown tables return an explicit size result',()=>{const header='| '+Array.from({length:33},()=> 'a').join(' | ')+' |\n| '+Array.from({length:33},()=> '---').join(' | ')+' |';expect(documentModel(utf8(header),'markdown')).toEqual({status:'size'});});
test('timeline uses canonical date_field and omits missing dates without using updated_at',async()=>{const b=(await openBrain(demoSource()))!,notes=b.objects.get('notes')!,guide=b.objects.get('guide')!;const rows=timelineRows([guide,notes],{kind:'timeline',date_field:'observed_at'});expect(rows?.total).toBe(2);expect(rows?.rows.map(r=>r.object.id)).toEqual(['notes']);expect(timelineRows([guide,notes],{kind:'timeline',field:'observed_at'})).toBeUndefined();});

test('timeline display is localized, date-only stays date-only and instants disclose UTC',()=>{expect(formatTimelineDate('2026-01-02','en')).toBe('2 Jan 2026');expect(formatTimelineDate('2026-01-02T09:00:00+09:00','en')).toContain('00:00');expect(formatTimelineDate('2026-01-02T09:00:00+09:00','en')).toMatch(/UTC|GMT/);expect(formatTimelineDate('not-a-date','ja')).toBe('not-a-date');});

test('only a matching leading heading is collapsed and paragraph anchors are preserved',()=>{
 const r=documentModel(utf8('## 第六十七話　**海の朝**\n\n海の朝\n\n## 第六十七話 海の朝'),'markdown');
 if(r.status!=='ready')throw Error('Missing document');
 const {blocks,paragraphs}=r.document;
 const offset=titleOffset(blocks[0],'第六十七話 海の朝');
 expect(offset).toBe(1);
 expect(blocks.slice(offset).map(x=>x.kind)).toEqual(['paragraph','heading']);
 expect(blocks[offset]).toMatchObject({paragraphIndex:0});
 expect(paragraphs[0].text).toBe('海の朝');
 expect(titleOffset(blocks[1],'海の朝')).toBe(0);
 expect(titleOffset(blocks[0],'第六十七話')).toBe(0);
 expect(titleOffset(blocks[0],'第六十八話 海の朝')).toBe(0);
 expect(titleOffset(undefined,'海の朝')).toBe(0);
 const linked=documentModel(utf8('## **[海の朝](chapter.md)**'),'markdown');
 if(linked.status!=='ready')throw Error('Missing link');
 expect(titleOffset(linked.document.blocks[0],'海の朝')).toBe(0);
});
test('vertical titles keep author numbering without prepending another chapter number',()=>{
 expect(verticalTitle('第六十七話 海の朝',67,true)).toBe('第六十七話 海の朝');
 expect(verticalTitle('第１２章',12,true)).toBe('第１２章');
 expect(verticalTitle('Chapter IV',4,false)).toBe('Chapter IV');
 expect(verticalTitle('海の朝',1,true)).toBe('第1章　海の朝');
});

test('collected first chapter keeps its introduction, bookmark indexes and later headings',()=>{
 const r=documentModel(utf8('短編集\n\n# 短編集\n\n全三話・完結\n\n## 第一話 朝\n\n本文\n\n## 第一話 朝'),'markdown');
 if(r.status!=='ready')throw Error('Missing document');
 const original=r.document.blocks;
 expect(chapterBlocks(original,'短編集','第一話 朝',0)).toEqual([original[0],original[2],original[4],original[5]]);
 expect(chapterBlocks(original,'短編集','第一話 朝',2)).toEqual([original[2],original[4],original[5]]);
 expect(chapterBlocks(original,'短編集','第一話 朝',4)).toEqual(original.slice(4));
 expect(chapterBlocks(original,'別作品','第一話 朝',0)).toEqual(original);
 expect(original[4]).toMatchObject({paragraphIndex:2});
});
