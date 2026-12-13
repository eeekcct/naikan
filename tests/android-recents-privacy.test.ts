import {expect,test} from 'bun:test';
const {protectRecents}=require('../plugins/with-android-recents-privacy.js') as {protectRecents:(source:string)=>string};
const template='class MainActivity : ReactActivity() {\n  override fun onCreate(savedInstanceState: Bundle?) {\n    super.onCreate(null)\n  }\n}';
test('protect recents before React activity initialization on all supported Android versions',()=>{
 const output=protectRecents(template);
 expect(output).toContain('setRecentsScreenshotEnabled(false)');
 expect(output).toContain('FLAG_SECURE');
 expect(output).toContain('SDK_INT >= 33');
 expect(output.indexOf('setRecentsScreenshotEnabled')).toBeLessThan(output.indexOf('super.onCreate'));
 expect(protectRecents(output)).toBe(output);
});
test('reject unknown or ambiguous native template',()=>{
 expect(()=>protectRecents('class MainActivity {}')).toThrow();
 expect(()=>protectRecents(template+'\n'+template)).toThrow();
});
