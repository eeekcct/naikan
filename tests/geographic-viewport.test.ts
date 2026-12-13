import {expect,test} from 'bun:test';
import {clipSegment,geographicLayout,initialViewport} from '../src/brain/geographic';
test('clip line to viewport and reject invisible segments',()=>{expect(clipSegment({x:-10,y:5},{x:20,y:5},10,10)).toEqual([{x:0,y:5},{x:10,y:5}]);expect(clipSegment({x:-10,y:-5},{x:20,y:-5},10,10)).toBeUndefined();});
test('viewport changes projected position without changing source',()=>{const points=[[{lat:35,lon:139,row:0},{lat:36,lon:140,row:1}]];const p=geographicLayout(points,300,260),q=geographicLayout(points,300,260,{...initialViewport,panX:.2});expect(q[0][0].x-p[0][0].x).toBeCloseTo(60);});
