import {gitBlobId} from '../src/brain/blob-cache';
import {utf8} from '../src/brain/model';
import {expect,test} from 'bun:test';
import {fixture,indexedFiles,fixtureSource} from '../src/brain/fixture';
import {offlinePaths,capturePublicSnapshot,restorePublicSnapshot,savePublicSnapshot,loadPublicSnapshot,type SnapshotStore} from '../src/brain/offline-snapshot';
import {search,content,canonical,openBrain} from '../src/brain/model';
const name='owner/repo',identity='repo-42',commit='a'.repeat(40),files=indexedFiles(fixture),paths=['brain.json','index/all.json','objects/guide/object.json','objects/guide/body.md'];
const online=()=>({...fixtureSource(files,identity,name+'@'+commit),label:name});
test('restore exact acquired content offline and explicitly report missing files',async()=>{
 const c=new AbortController(),raw=await capturePublicSnapshot(online(),paths,c.signal);
 const restored=await restorePublicSnapshot(raw,{name,identity},c.signal);
 expect(restored.commit).toBe(commit);expect(restored.partial).toBe(true);
 expect(search(restored.brain,'garden')[0].id).toBe('guide');
 expect(await restored.source.read('objects/guide/body.md')).toBe(files['objects/guide/body.md']);
 const guide=canonical(restored.brain,'guide')!;
 expect(await content(restored.brain,guide,guide.content[0])).toBe(files['objects/guide/body.md']);
 await expect(restored.source.read('objects/notes/body.md')).rejects.toThrow('not downloaded');
 await expect(restored.source.listPaths!()).rejects.toThrow();
 c.abort();await expect(restored.source.read('brain.json')).rejects.toThrow('closed');
});
test('reject private, incomplete, tampered and wrong-scope snapshots',async()=>{
 const signal=new AbortController().signal,src=online();
 await expect(capturePublicSnapshot({...src,private:true},paths,signal)).rejects.toThrow('public');
 await expect(capturePublicSnapshot(src,['brain.json'],signal)).rejects.toThrow();
 const raw=await capturePublicSnapshot(src,paths,signal);
 await expect(restorePublicSnapshot(raw,{name,identity:'repo-43'},signal)).rejects.toThrow();
 const corrupted=JSON.parse(raw);corrupted.payload+=' ';
 await expect(restorePublicSnapshot(JSON.stringify(corrupted),{name,identity},signal)).rejects.toThrow('checksum');
});
test('storage boundary only replaces after a complete valid capture',async()=>{
 const data=new Map<string,string>(),store:SnapshotStore={async read(k){return data.get(k)??null;},async replace(k,v){data.set(k,v);},async remove(k){data.delete(k);}};
 const signal=new AbortController().signal;
 expect(await loadPublicSnapshot(store,{name,identity},signal)).toBeNull();
 await savePublicSnapshot(store,online(),paths,signal);
 const previous=data.get(identity);
 await expect(savePublicSnapshot(store,online(),['brain.json'],signal)).rejects.toThrow();
 expect(data.get(identity)).toBe(previous);
 expect((await loadPublicSnapshot(store,{name,identity},signal))?.commit).toBe(commit);
 await store.remove(identity);expect(await loadPublicSnapshot(store,{name,identity},signal)).toBeNull();
});

test('offline selection includes canonical metadata and only acquired declared content',async()=>{
 const src=online();src.acquiredPaths=()=>['objects/guide/body.md','objects/notes/object.json','README.md','objects/guide/undeclared.txt'];
 const signal=new AbortController().signal,b=(await openBrain(src))!;
 expect(await offlinePaths(b,signal)).toEqual(['brain.json','index/all.json','objects/guide/object.json','objects/guide/body.md','objects/notes/object.json']);
});

test('reuse previously stored bytes only when current Git blob ID and size match',async()=>{
 const signal=new AbortController().signal,old=await restorePublicSnapshot(await capturePublicSnapshot(online(),paths,signal),{name,identity},signal);
 const changed={...files,'objects/guide/body.md':'updated text'},reads:string[]=[];
 const next={...fixtureSource(changed,identity,name+'@'+'b'.repeat(40),p=>reads.push(p)),label:name,async blobInfo(path:string){const bytes=utf8(changed[path as keyof typeof changed]);return {sha:gitBlobId(bytes),size:bytes.length};}};
 const raw=await capturePublicSnapshot(next,paths,signal,old.source);
 expect(reads).toEqual(['objects/guide/body.md']);
 expect(await (await restorePublicSnapshot(raw,{name,identity},signal)).source.read('objects/guide/body.md')).toBe('updated text');
});

test('SHA-256 offline snapshots restore and reuse only exact bytes matching the live format',async()=>{
 const signal=new AbortController().signal,sha='c'.repeat(64),old=await restorePublicSnapshot(await capturePublicSnapshot(online(),paths,signal),{name,identity},signal);
 const changed={...files,'objects/guide/body.md':'SHA-256 update'},reads:string[]=[];
 const next={...fixtureSource(changed,identity,name+'@'+sha,p=>reads.push(p)),label:name,async blobInfo(path:string){const bytes=utf8(changed[path as keyof typeof changed]);return {sha:gitBlobId(bytes,'sha256'),size:bytes.length};}};
 const raw=await capturePublicSnapshot(next,paths,signal,old.source);expect(reads).toEqual(['objects/guide/body.md']);
 const restored=await restorePublicSnapshot(raw,{name,identity},signal);expect(restored.commit).toBe(sha);expect(await restored.source.read('objects/guide/body.md')).toBe('SHA-256 update');
 await expect(capturePublicSnapshot({...next,async blobInfo(path:string){const bytes=utf8(changed[path as keyof typeof changed]);return {sha:gitBlobId(bytes),size:bytes.length};}},paths,signal,old.source)).rejects.toThrow('Invalid offline blob identity');
});
