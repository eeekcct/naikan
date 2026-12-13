import {expect,test} from 'bun:test';
import {readFileSync} from 'node:fs';
test('preview workflow never receives a signing key or signs an APK',()=>{
 const wf=readFileSync('.github/workflows/android-preview.yml','utf8');
 expect(wf).not.toContain('secrets.');
 expect(wf).not.toContain('keytool -genkeypair');
 expect(wf).not.toContain('apksigner" sign');
 expect(wf).toContain('unsigned-preview.init.gradle');
 expect(wf).toContain('naikan-unsigned.apk');
 const result=Bun.spawnSync(['bash','-n','scripts/sign-apk.sh']);
 expect(result.exitCode).toBe(0);
});
