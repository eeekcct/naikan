import {expect,test} from 'bun:test';
const {removeLegacyCaptureRestrictions,installLifecycle,extractionRules,backupRules}=require('../plugins/with-android-recents-privacy.js') as {removeLegacyCaptureRestrictions:(source:string)=>string;installLifecycle:(source:string)=>string;extractionRules:string;backupRules:string};
const template='class MainActivity : ReactActivity() {\n  override fun onCreate(savedInstanceState: Bundle?) {\n    super.onCreate(null)\n  }\n}';
test('fresh native projects do not add screenshot or Overview restrictions',()=>{
 const output=installLifecycle(removeLegacyCaptureRestrictions(template));
 expect(output).not.toContain('FLAG_SECURE');
 expect(output).not.toContain('setRecentsScreenshotEnabled');
 expect(removeLegacyCaptureRestrictions(output)).toBe(output);
});
test('remove exact legacy generated capture restrictions, reject unknown hooks',()=>{
 const legacy=template.replace('    super.onCreate(null)',[
  '    // naikan: protect recents',
  '    window.addFlags(android.view.WindowManager.LayoutParams.FLAG_SECURE)',
  '    if (android.os.Build.VERSION.SDK_INT >= 33) {',
  '      setRecentsScreenshotEnabled(false)',
  '    }',
  '    super.onCreate(null)'
 ].join('\n'));
 expect(removeLegacyCaptureRestrictions(legacy)).toBe(template);
 expect(()=>removeLegacyCaptureRestrictions(legacy.replace('false','true'))).toThrow();
 expect(()=>removeLegacyCaptureRestrictions(legacy+'\n'+legacy)).toThrow();
});
test('native pause covers before React pause and resume checks remain native',()=>{
 const output=installLifecycle(removeLegacyCaptureRestrictions(template));
 expect(output.indexOf('PrivacyCover.paused(this)')).toBeLessThan(output.indexOf('super.onPause()'));
 expect(output.indexOf('PrivacyCover.resumed(this)')).toBeLessThan(output.indexOf('super.onResume()'));
 expect(installLifecycle(output)).toBe(output);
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
