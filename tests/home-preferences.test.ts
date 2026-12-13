import {expect,test} from 'bun:test';
import {defaultHome,decodeHome,moveHome} from '../src/brain/home-preferences';
test('home preferences retain order and hidden sections',()=>{
 expect(decodeHome('["collections","stats"]')).toEqual(['collections','stats']);
 expect(decodeHome('[]')).toEqual([]);
 for(const bad of [null,'{}','["stats","stats"]','["unknown"]','[1]','x'.repeat(129)])expect(decodeHome(bad)).toBeNull();
 const d=defaultHome();expect(moveHome(d,0,1)).toEqual(['recent','stats','collections']);expect(d).toEqual(defaultHome());expect(moveHome(d,0,-1)).toEqual(d);
});
