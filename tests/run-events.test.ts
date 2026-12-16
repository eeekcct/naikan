import {test,expect} from 'bun:test';
import {eventRoute,routeReference,routeRows} from '../src/brain/run-events';
import {localDay} from '../src/brain/instant';
import {timeGroup} from '../src/brain/activity';
import type {Source} from '../src/brain/model';

const dir='health/coros/2026-01-01';
const proof={review:'confirmed',sources:[{locator:'https://github.com/org/sample/blob/'+'a'.repeat(40)+'/'+dir+'/activities.jsonl',selector:'LabelId 9223372036854775801'}]};
const point=(time:string)=>'<trkpt lat="1" lon="2"><time>2026-01-01T00:00:'+time+'Z</time></trkpt>';
const track='<trkseg>'+point('00')+point('02')+'</trkseg>';
test('same-day activities use an exact string identifier and a local numeric route only',async()=>{
 const paths:string[]=[];
 let file='routes/42.gpx';
 const source={label:'Org/Sample',read:async(path:string)=>{
   paths.push(path);
   return path.endsWith('jsonl')?[['9223372036854775800','routes/23.gpx'],['9223372036854775801',file]]
     .map(([source_activity_label_id,route_file])=>JSON.stringify({source_activity_label_id,route_file})).join('\n'):track;
 }} as Source;
 expect((await eventRoute(source,proof))?.length).toBe(2);
 expect(paths).toEqual([dir+'/activities.jsonl',dir+'/routes/42.gpx']);
 file='../42.gpx';
 expect(await eventRoute(source,proof)).toBeUndefined();
 expect(paths.length).toBe(3);
 expect(routeReference('other/sample',proof)).toBeUndefined();
 expect(routeRows(track+track)).toBeUndefined();
 expect(routeRows(track.replace('lat="1"','lat="91"'))).toBeUndefined();
});
test('calendar boundaries keep the device day and leave dates unshifted',()=>{
 const instant=new Date(2024,0,1,0,1).toISOString();
 expect(localDay(instant)).toBe('2024-01-01');
 expect(timeGroup(instant,'week')).toBe('2024-01-01');
 expect(timeGroup(instant,'month')).toBe('2024-01');
 expect(timeGroup(instant,'year')).toBe('2024');
 expect(localDay('2024-01-01')).toBe('2024-01-01');
});
