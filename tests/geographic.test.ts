import {expect,test} from 'bun:test';
import {geographicRows,geographicLayout} from '../src/brain/geographic';
const columns=[{name:'lat',type:'number'},{name:'lon',type:'number'},{name:'time',type:'datetime'}],spec={kind:'route',latitude:'lat',longitude:'lon',order_by:'time'};
test('route orders by time and breaks at missing coordinates',()=>{
 const r=geographicRows([['1','179','2026-01-03T00:00:00Z'],['2','-179','2026-01-01T00:00:00Z'],['','0','2026-01-02T00:00:00Z'],['1','2',''],['100','4','2026-01-04T00:00:00Z']],columns,spec);
 expect(r.segments.map(s=>s.map(p=>p.row))).toEqual([[1],[0]]);expect(r.missingTime).toBe(1);expect(r.missingCoordinates).toBe(2);
 const p=geographicLayout(r.segments,300,260).flat();expect(p.every(x=>x.x>=0&&x.x<=300&&x.y>=0&&x.y<=260)).toBe(true);
});
test('invalid coordinate values and degenerate layout',()=>{
 const r=geographicRows([['0','0',''],['0x1','0',''],['1','Infinity','']],columns,{...spec,kind:'map'});expect(r.missingCoordinates).toBe(2);expect(geographicLayout(r.segments,300,260)[0][0]).toMatchObject({x:150,y:130});expect(()=>geographicRows(Array.from({length:2001},()=>['0','0','']),columns,spec)).toThrow();
});
