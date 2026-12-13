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

test('unsigned APK structural validator rejects signing metadata',()=>{
 const result=Bun.spawnSync(['python3','-c',`import tempfile,zipfile,subprocess,pathlib
with tempfile.TemporaryDirectory() as directory:
 p=pathlib.Path(directory)/"test.apk"
 with zipfile.ZipFile(p,"w") as z:
  z.writestr("AndroidManifest.xml",b"fixture")
  z.writestr("classes.dex",b"fixture")
 assert subprocess.run(["python3","scripts/check-unsigned-apk.py",str(p)]).returncode==0
 with zipfile.ZipFile(p,"a") as z: z.writestr("META-INF/CERT.RSA",b"fixture")
 assert subprocess.run(["python3","scripts/check-unsigned-apk.py",str(p)]).returncode!=0
`]);
 expect(result.exitCode).toBe(0);
});
