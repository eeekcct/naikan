import {expect,test} from 'bun:test';
const {protectRecents,installLifecycle,extractionRules,backupRules}=require('../plugins/with-android-recents-privacy.js') as {protectRecents:(source:string)=>string;installLifecycle:(source:string)=>string;extractionRules:string;backupRules:string};
const template='class MainActivity : ReactActivity() {\n  override fun onCreate(savedInstanceState: Bundle?) {\n    super.onCreate(null)\n  }\n}';
test('apply secure window unconditionally before React startup, with additional API 33 recents protection',()=>{
 const output=protectRecents(template);
 expect(output).toContain('setRecentsScreenshotEnabled(false)');
 expect(output).toContain('window.addFlags(android.view.WindowManager.LayoutParams.FLAG_SECURE)');
 expect(output.indexOf('FLAG_SECURE')).toBeLessThan(output.indexOf('SDK_INT >= 33'));
 expect(output.indexOf('FLAG_SECURE')).toBeLessThan(output.indexOf('super.onCreate'));
 expect(output.match(/FLAG_SECURE/g)?.length).toBe(1);
 expect(output).not.toContain('} else {');
 expect(output).toContain('SDK_INT >= 33');
 expect(output.indexOf('setRecentsScreenshotEnabled')).toBeLessThan(output.indexOf('super.onCreate'));
 expect(protectRecents(output)).toBe(output);
});
test('reject unknown or ambiguous native template',()=>{
 expect(()=>protectRecents('class MainActivity {}')).toThrow();
 expect(()=>protectRecents(template+'\n'+template)).toThrow();
});

test('native pause covers before React pause and resume checks remain native',()=>{
 const output=installLifecycle(protectRecents(template));
 expect(output.indexOf('PrivacyCover.paused(this)')).toBeLessThan(output.indexOf('super.onPause()'));
 expect(output.indexOf('PrivacyCover.resumed(this)')).toBeLessThan(output.indexOf('super.onResume()'));
 expect(output.indexOf('PrivacyCover.windowFocus(this, hasFocus)')).toBeGreaterThan(-1);
 expect(output.indexOf('PrivacyCover.windowFocus(this, hasFocus)')).toBeLessThan(output.indexOf('super.onWindowFocusChanged(hasFocus)'));
 expect(output.indexOf('PrivacyCover.topResumed(this, isTopResumedActivity)')).toBeGreaterThan(-1);
 expect(output.indexOf('PrivacyCover.topResumed(this, isTopResumedActivity)')).toBeLessThan(output.indexOf('super.onTopResumedActivityChanged(isTopResumedActivity)'));
 expect(installLifecycle(output)).toBe(output);
 expect(()=>installLifecycle(output.replace('PrivacyCover.windowFocus(this, hasFocus)','oldHook()'))).toThrow('obsolete privacy lifecycle hooks');
 expect(()=>installLifecycle(template.replace('class MainActivity','override fun onWindowFocusChanged(hasFocus: Boolean) {}\nclass MainActivity'))).toThrow();
 expect(()=>installLifecycle(template.replace('class MainActivity','override fun onPause() {}\nclass MainActivity'))).toThrow();
});
test('backup rules exclude ordinary and device-protected storage in both transfer modes',()=>{
 for(const domain of ['root','file','database','sharedpref','external','device_root','device_file','device_database','device_sharedpref']){
  const exclusion='<exclude domain="'+domain+'" path="." />';
  expect(backupRules).toContain(exclusion);
  expect(extractionRules.split(exclusion).length).toBe(3);
 }
 expect(extractionRules).toContain('<cloud-backup>');
 expect(extractionRules).toContain('<device-transfer>');
});
