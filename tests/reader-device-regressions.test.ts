import {expect,test} from 'bun:test';
import {documentModel} from '../src/core/reader-content';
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
