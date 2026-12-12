import {test,expect} from 'bun:test';
import {chartLayout,formatNumber,exactNumber} from '../src/brain/chart-layout';
test('signed values share the zero baseline',()=>{const c=chartLayout([{label:'a',value:-5},{label:'b',value:8}])!;expect(c.position(-5)).toBeGreaterThan(c.zero);expect(c.position(8)).toBeLessThan(c.zero);expect(c.ticks.some(t=>t.label==='0')).toBe(true);expect(c.ticks.length).toBeLessThanOrEqual(8);});
test('all zero and empty are distinct',()=>{expect(chartLayout([{label:'a',value:null}])).toBeNull();const c=chartLayout([{label:'a',value:0}])!;expect(Number.isFinite(c.zero)).toBe(true);expect(c.ticks.length).toBeGreaterThan(1);});
test('large finite magnitudes never overflow geometry',()=>{const c=chartLayout([{label:'a',value:-1.7e308},{label:'b',value:1.7e308}])!;expect(c.position(-1.7e308)).toBeGreaterThan(c.position(1.7e308));expect(c.ticks.every(t=>Number.isFinite(t.position))).toBe(true);expect(formatNumber(0)).toBe('0');});

test('exact display does not round measurements',()=>{expect(exactNumber(12345.6789)).toBe('12345.6789');expect(new Set(chartLayout([{label:'a',value:0}])!.ticks.map(t=>t.label)).size).toBeGreaterThan(1);});

test('axis uses readable increments and finite extreme ticks',()=>{const a=chartLayout([{label:'a',value:82}])!;expect(a.ticks.map(t=>t.label)).toEqual(['100','75','50','25','0']);const b=chartLayout([{label:'a',value:Number.MAX_VALUE},{label:'b',value:-Number.MAX_VALUE}])!;expect(b.ticks.every(t=>t.label!=='—'&&t.position>=0&&t.position<=1)).toBe(true);});
