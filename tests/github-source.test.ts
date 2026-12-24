import {expect,test} from 'bun:test';
import {snapshotStatus} from '../src/brain/snapshot-status';
import {gitBlobId} from '../src/brain/blob-cache';
import {ConnectionFailure,pendingConnection} from '../src/brain/connection-error';
import {githubSource,type GitHubFetch,type GitHubRequest} from '../src/brain/github-source';
import {appAccessToken} from '../src/brain/device-flow-core';
import {clearIndexCache} from '../src/brain/index-cache';
import {fixture,fixtureSource,indexedFiles} from '../src/brain/fixture';
import {openBrain,fullObject,content,utf8} from '../src/brain/model';
const fake='ghu_'+'X'.repeat(40),base='https://api.github.com/repos/test/brain',commit='a'.repeat(40),tree='b'.repeat(40),blob='b6fc4c620b67d95f953a5c1c1230aaab5db5a1b0';
function mock(privateRepo=true,change?:(suffix:string)=>{status?:number;url?:string;redirected?:boolean;body?:string}|undefined,format:'sha1'|'sha256'='sha1'){
 const commit='a'.repeat(format==='sha1'?40:64),tree='b'.repeat(commit.length),blob=gitBlobId(utf8('hello'),format);
 const calls:{url:string;request:GitHubRequest}[]=[];
 const fetch:GitHubFetch=async(url,request)=>{
  calls.push({url,request});const suffix=url.slice(base.length);
  const json=suffix===''?{id:42,private:privateRepo,full_name:'Test/Brain',default_branch:'main'}:suffix==='/commits?per_page=1&sha=main'?[{sha:commit,commit:{tree:{sha:tree}}}]:suffix==='/git/trees/'+tree?{truncated:false,tree:[{path:'README.md',sha:blob,type:'blob',mode:'100644',size:5}]}:undefined;
  const defaults=json===undefined?'hello':JSON.stringify(json),over=change?.(suffix),response=new Response(over?.body??defaults,{status:over?.status??200});
  return {ok:response.ok,status:response.status,headers:response.headers,body:response.body,redirected:over?.redirected??false,url:over?.url??url};
 };
 return {fetch,calls};
}
test('authenticated candidate reads only selected repository at pinned snapshot and closes on abort',async()=>{
 const m=mock(),c=new AbortController();const source=await githubSource(m.fetch,'test/brain',c.signal,{expectedPrivate:true,token:fake},'repo-42');
 expect(source.identity).toBe('repo-42');expect(source.defaultBranch).toBe('main');expect(source.reuseIndex).toBe(false);expect(source.key).toBe('test/brain@'+commit);expect(await source.read('README.md')).toBe('hello');
 expect(m.calls.map(c=>c.url)).toEqual([base,base+'/commits?per_page=1&sha=main',base+'/git/trees/'+tree,base+'/git/blobs/'+blob]);
 for(const {request} of m.calls){expect(request.method).toBe('GET');expect(request.redirect).toBe('error');expect(request.credentials).toBe('omit');expect(request.headers.Authorization).toBe('Bearer '+fake);}
 expect(JSON.stringify(source)).not.toContain(fake);
 c.abort();await expect(source.read('README.md')).rejects.toThrow('closed');expect(m.calls.length).toBe(4);
});
test('an open cached reader survives a network outage and closes on a denied request',async()=>{
 const m=mock(),c=new AbortController();
 let mode:'online'|'offline'|'denied'='online',closed=0;
 const fetch:GitHubFetch=async(url,request)=>{
  if(mode==='offline')throw Error('offline');
  const result=await m.fetch(url,request);
  return mode==='denied'?{...result,ok:false,status:403}:result;
 };
 const source=await githubSource(fetch,'test/brain',c.signal,{expectedPrivate:true,token:fake,expiresAt:Date.now()+300_000,onClose:()=>{closed++;}});
 expect(await source.read('README.md')).toBe('hello');
 mode='offline';
 await expect(source.listPaths!()).rejects.toThrow('GitHub request failed');
 expect(await source.read('README.md')).toBe('hello');
 expect(closed).toBe(0);
 mode='denied';
 await expect(source.listPaths!()).rejects.toThrow('denied');
 expect(closed).toBe(1);
 expect(source.mediaSession?.aborted).toBe(true);
 await expect(source.read('README.md')).rejects.toThrow('closed');
 c.abort();
});
test('an already expired token closes the snapshot before any network request',async()=>{
 const m=mock();let closed=0;
 await expect(githubSource(m.fetch,'test/brain',new AbortController().signal,{expectedPrivate:true,token:fake,expiresAt:Date.now()-1,onClose:()=>{closed++;}})).rejects.toThrow('closed');
 expect(closed).toBe(1);expect(m.calls).toHaveLength(0);
});
test('no anonymous transport even for public repositories',async()=>{
 const m=mock(false);
 await expect(githubSource(m.fetch,'test/brain',new AbortController().signal,{expectedPrivate:false,token:''})).rejects.toThrow();
 expect(m.calls).toHaveLength(0);
});
test('reject classic token, repository ID mismatch, visibility mismatch and redirects',async()=>{
 for(const token of ['ghp_fake','github_pat_'+'A'.repeat(40),'ghu_','ghu_'+'A'.repeat(513),fake+'\n'])expect(()=>appAccessToken(token)).toThrow();
 const id=mock();await expect(githubSource(id.fetch,'test/brain',new AbortController().signal,{expectedPrivate:true,token:fake},'repo-43')).rejects.toThrow('identity changed');expect(id.calls.length).toBe(1);
 const p=mock(false);await expect(githubSource(p.fetch,'test/brain',new AbortController().signal,{expectedPrivate:true,token:fake})).rejects.toThrow('visibility');
 for(const over of [{redirected:true},{url:'https://other.invalid/'}]){const m=mock(true,()=>over);await expect(githubSource(m.fetch,'test/brain',new AbortController().signal,{expectedPrivate:true,token:fake})).rejects.toThrow('Unexpected GitHub response URL');expect(m.calls.length).toBe(1);}
});
test('HTTP denial closes authenticated snapshot; exception messages never contain token',async()=>{
 const m=mock(true,s=>s.startsWith('/git/blobs/')?{status:401,body:fake}:undefined),c=new AbortController();const source=await githubSource(m.fetch,'test/brain',c.signal,{expectedPrivate:true,token:fake});
 await expect(source.read('README.md')).rejects.toThrow('authentication failed');await expect(source.read('README.md')).rejects.toThrow('closed');expect(m.calls.length).toBe(4);
 const failure:GitHubFetch=async()=>{throw Error(fake);};await expect(githubSource(failure,'test/brain',new AbortController().signal,{expectedPrivate:true,token:fake})).rejects.toThrow('GitHub request failed or was canceled');
});
test('private snapshot index never uses shared shard cache',async()=>{
 clearIndexCache();const files=indexedFiles(fixture);const reads:string[]=[];
 await openBrain(fixtureSource(files,'repo-42','public'));
 const privateSource={...fixtureSource(files,'repo-42','private',p=>reads.push(p)),reuseIndex:false};
 await openBrain(privateSource);expect(reads.some(p=>p.startsWith('index/'))).toBe(true);
 reads.length=0;await openBrain(privateSource);expect(reads.some(p=>p.startsWith('index/'))).toBe(true);
 clearIndexCache();
});
test('byte caps and malformed metadata fail without leaking response',async()=>{
 const invalid=mock(true,()=>({body:fake}));await expect(githubSource(invalid.fetch,'test/brain',new AbortController().signal,{expectedPrivate:true,token:fake})).rejects.toThrow('Invalid GitHub JSON response');
 const oversized=mock(true,()=>({body:'x'.repeat(256*1024+1)}));await expect(githubSource(oversized.fetch,'test/brain',new AbortController().signal,{expectedPrivate:true,token:fake})).rejects.toThrow('Response limit exceeded');
 expect(utf8(fake).length).toBeLessThan(512);
});

test('both visibilities share the same authenticated, session-only read and refresh policy',async()=>{
 for(const expectedPrivate of [true,false]){
  const access={expectedPrivate,token:fake};
  for(let refresh=0;refresh<2;refresh++){
   const owner=new AbortController(),m=mock(expectedPrivate);
   const source=await githubSource(m.fetch,'test/brain',owner.signal,access,'repo-42');
   expect(source.sessionOnly).toBe(true);
   expect(source.mediaSession?.aborted).toBe(false);
   expect(m.calls.map(c=>c.url)).toEqual([base,base+'/commits?per_page=1&sha=main',base+'/git/trees/'+tree]);
   expect(source.reuseIndex).toBe(false);
   expect(source.diagnostics?.().requestLimit).toBe(256);
   expect(await source.read('README.md')).toBe('hello');
   expect(await source.read('README.md')).toBe('hello');
   expect(m.calls).toHaveLength(4);
   for(const {request} of m.calls){
    expect(request.headers.Authorization).toBe('Bearer '+fake);
    expect(request.headers['Cache-Control']).toBe('no-store');
   }
   owner.abort();
   expect(source.mediaSession?.aborted).toBe(true);
   await expect(source.read('README.md')).rejects.toThrow('closed');
  }
 }
});
test('same-size altered bytes fail the Git object identity check',async()=>{const m=mock(false,s=>s.startsWith('/git/blobs/')?{body:'HELLO'}:undefined);const a=await githubSource(m.fetch,'test/brain',new AbortController().signal,{expectedPrivate:false,token:fake});await expect(a.read('README.md')).rejects.toThrow('Git blob integrity mismatch');expect(gitBlobId(utf8('hello'))).toBe(blob);});

test('session reuse still checks each declared blob size',async()=>{const m=mock(false,s=>s==='/git/trees/'+tree?{body:JSON.stringify({truncated:false,tree:[{path:'README.md',sha:blob,type:'blob',mode:'100644',size:5},{path:'other.md',sha:blob,type:'blob',mode:'100644',size:4}]})}:undefined);const a=await githubSource(m.fetch,'test/brain',new AbortController().signal,{expectedPrivate:false,token:fake});expect(await a.read('README.md')).toBe('hello');await expect(a.read('other.md')).rejects.toThrow('Blob size mismatch');});

test('authorized public repository uses bearer token and verifies visibility',async()=>{
 const m=mock(false),c=new AbortController();const source=await githubSource(m.fetch,'test/brain',c.signal,{expectedPrivate:false,token:fake},'repo-42');
 expect(source.sessionOnly).toBe(true);expect(source.reuseIndex).toBe(false);expect(await source.read('README.md')).toBe('hello');expect(m.calls.every(x=>x.request.headers.Authorization==='Bearer '+fake)).toBe(true);
 const changed=mock(true);await expect(githubSource(changed.fetch,'test/brain',new AbortController().signal,{expectedPrivate:false,token:fake},'repo-42')).rejects.toThrow('visibility');expect(changed.calls.length).toBe(1);c.abort();await expect(source.read('README.md')).rejects.toThrow('closed');
});

test('initial HTTP denial reports the actual request stage/status without prematurely closing the visible library',async()=>{
 const m=mock(true,s=>s==='/commits?per_page=1&sha=main'?{status:403,body:fake+' test/brain'}:undefined),c=new AbortController();
 const visible:{stage:string;status?:number}[]=[],gate=pendingConnection(issue=>{visible.push(issue);c.abort();});
 let error:unknown;try{await githubSource(m.fetch,'test/brain',c.signal,{expectedPrivate:true,token:fake,onClose:gate.close},'repo-42');}catch(e){error=e;}
 expect(error).toBeInstanceOf(ConnectionFailure);expect(c.signal.aborted).toBe(false);expect(visible).toEqual([]);
 const issue=gate.failure(error,'repository');expect(issue).toEqual({stage:'commit',reason:'GitHub rate limit or denied',status:403});expect(JSON.stringify(issue)).not.toContain(fake);expect(JSON.stringify(issue)).not.toContain('test/brain');expect(()=>gate.publish()).toThrow('GitHub rate limit or denied');
});
test('malformed setup and blob failures expose only allowlisted diagnostics',async()=>{
 const bad=mock(true,s=>s==='/git/trees/'+tree?{body:JSON.stringify({truncated:false,tree:[{path:fake+'/',sha:blob,type:'blob',mode:'100644'}]})}:undefined);
 let error:unknown;try{await githubSource(bad.fetch,'test/brain',new AbortController().signal,{expectedPrivate:true,token:fake});}catch(e){error=e;}
 expect(error).toBeInstanceOf(ConnectionFailure);expect((error as ConnectionFailure).issue).toEqual({stage:'tree',reason:'Invalid directory entry'});
 const m=mock(true,s=>s.startsWith('/git/blobs/')?{status:404,body:fake}:undefined),closed:unknown[]=[],gate=pendingConnection(issue=>closed.push(issue));
 const source=await githubSource(m.fetch,'test/brain',new AbortController().signal,{expectedPrivate:true,token:fake,onClose:gate.close});gate.publish();
 await expect(source.read('README.md')).rejects.toThrow('Repository or content unavailable');expect(closed).toEqual([{stage:'blob',reason:'Repository or content unavailable',status:404}]);
 await expect(source.read('README.md')).rejects.toThrow('closed');
});

test('SHA-256 repository opens and verifies exact blobs using the pinned format',async()=>{
 const c=new AbortController(),m=mock(true,undefined,'sha256'),commit='a'.repeat(64),tree='b'.repeat(64),blob=gitBlobId(utf8('hello'),'sha256');
 const s=await githubSource(m.fetch,'test/brain',c.signal,{expectedPrivate:true,token:fake},'repo-42');
 expect(s.key).toBe('test/brain@'+commit);expect(await s.read('README.md')).toBe('hello');
 expect(m.calls.map(x=>x.url)).toEqual([base,base+'/commits?per_page=1&sha=main',base+'/git/trees/'+tree,base+'/git/blobs/'+blob]);
 expect(m.calls.every(x=>x.request.headers.Authorization==='Bearer '+fake)).toBe(true);
 c.abort();await expect(s.read('README.md')).rejects.toThrow('closed');
});
test('SHA-256 transport rejects mixed commit/tree, mixed entries and same-size tampering',async()=>{
 const signal=new AbortController().signal,sha='a'.repeat(64),tree='b'.repeat(64);
 const mixed=mock(true,s=>s==='/commits?per_page=1&sha=main'?{body:JSON.stringify([{sha,commit:{tree:{sha:'b'.repeat(40)}}}])}:undefined,'sha256');
 await expect(githubSource(mixed.fetch,'test/brain',signal,{expectedPrivate:true,token:fake})).rejects.toThrow('Invalid snapshot');expect(mixed.calls.length).toBe(2);
 const entry=mock(true,s=>s==='/git/trees/'+tree?{body:JSON.stringify({truncated:false,tree:[{path:'README.md',sha:blob,type:'blob',mode:'100644',size:5}]})}:undefined,'sha256');
 await expect(githubSource(entry.fetch,'test/brain',signal,{expectedPrivate:true,token:fake})).rejects.toThrow('Invalid directory entry');expect(entry.calls.length).toBe(3);
 const corrupted=mock(true,s=>s.startsWith('/git/blobs/')?{body:'HELLO'}:undefined,'sha256');
 const reader=await githubSource(corrupted.fetch,'test/brain',signal,{expectedPrivate:true,token:fake});await expect(reader.read('README.md')).rejects.toThrow('Git blob integrity mismatch');
});
test('authorized SHA-256 refresh fetches blobs again for every repository',async()=>{
 const signal=new AbortController().signal,access={expectedPrivate:false,token:fake},first=mock(false,undefined,'sha256'),second=mock(false,undefined,'sha256');
 const a=await githubSource(first.fetch,'test/brain',signal,access,'repo-42');expect(await a.read('README.md')).toBe('hello');const b=await githubSource(second.fetch,'test/brain',signal,access,'repo-42');expect(await b.read('README.md')).toBe('hello');expect(second.calls.length).toBe(4);
 const p=mock(true,undefined,'sha256');const privateReader=await githubSource(p.fetch,'test/brain',signal,{expectedPrivate:true,token:fake},'repo-42');expect(await privateReader.read('README.md')).toBe('hello');expect(p.calls.length).toBe(4);
});

test('flat 50,000-object Git tree supports lazy canonical metadata and body reads',async()=>{
 const files={...fixture},manifest=JSON.parse(files['brain.json']);
 const template=JSON.parse(files['objects/notes/object.json']);
 while(manifest.objects.length<50000){
  const id='extra-'+String(manifest.objects.length).padStart(5,'0');
  manifest.objects.push(id);
  files['objects/'+id+'/object.json']=JSON.stringify({...template,id,title:id});
 }
 files['brain.json']=JSON.stringify(manifest);
 const indexed=indexedFiles(files,80);
 // Build realistic GitHub JSON for only the directories the lazy reader
 // needs, while the flat objects/ listing contains all 50,000 members.
 const objectTree='c'.repeat(40),indexTree='d'.repeat(40),bookTree='e'.repeat(40);
 const treeEntry=(path:string,sha:string)=>({path,sha,type:'tree',mode:'040000',url:base+'/git/trees/'+sha});
 const blobs=new Map<string,string>();
 function blobEntry(path:string,value:string){
  const bytes=utf8(value),sha=gitBlobId(bytes);blobs.set(sha,value);
  return {path,sha,type:'blob',mode:'100644',size:bytes.length,url:base+'/git/blobs/'+sha};
 }
 const root={truncated:false,tree:[treeEntry('objects',objectTree),treeEntry('index',indexTree),blobEntry('brain.json',indexed['brain.json'])]};
 const index={truncated:false,tree:Object.entries(indexed).filter(([p])=>p.startsWith('index/')).map(([p,v])=>blobEntry(p.slice(6),v))};
 const obj={truncated:false,tree:manifest.objects.map((id:string)=>treeEntry(id,id==='book'?bookTree:'f'.repeat(40)))};
 const objectResponse=JSON.stringify(obj,null,2);
 expect(utf8(objectResponse).length).toBeGreaterThan(2*1024*1024);
 expect(utf8(objectResponse).length).toBeLessThan(20*1024*1024);
 // Use a canonical object with direct, existing textual content; book
 // itself may be a metadata-only work, so use the guide's verified body.
 const guideTree='1'.repeat(40),chapterTree='2'.repeat(40);
 const guide=JSON.parse(indexed['objects/guide/object.json']);
 obj.tree.find((entry:{path:string})=>entry.path==='chapter')!.sha=chapterTree;
 obj.tree.find((entry:{path:string})=>entry.path==='guide')!.sha=guideTree;
 const guideFiles=Object.entries(indexed).filter(([p])=>p.startsWith('objects/guide/')&&!p.slice('objects/guide/'.length).includes('/')).map(([p,v])=>blobEntry(p.slice('objects/guide/'.length),v));
 const objectFiles=(id:string)=>Object.entries(indexed).filter(([p])=>p.startsWith('objects/'+id+'/')&&!p.slice(('objects/'+id+'/').length).includes('/')).map(([p,v])=>blobEntry(p.slice(('objects/'+id+'/').length),v));
 const directories=new Map([[tree,JSON.stringify(root)],[indexTree,JSON.stringify(index)],[objectTree,JSON.stringify(obj,null,2)],[guideTree,JSON.stringify({truncated:false,tree:guideFiles})],[bookTree,JSON.stringify({truncated:false,tree:objectFiles('book')})],[chapterTree,JSON.stringify({truncated:false,tree:objectFiles('chapter')})]]);
 const calls:string[]=[];
 const fetch:GitHubFetch=async(url,request)=>{
  calls.push(url);expect(request.headers['Cache-Control']).toBe('no-store');
  const suffix=url.slice(base.length);let body:string|undefined;
  if(suffix==='')body=JSON.stringify({id:42,private:true,full_name:'Test/Brain',default_branch:'main'});
  else if(suffix==='/commits?per_page=1&sha=main')body=JSON.stringify([{sha:commit,commit:{tree:{sha:tree}}}]);
  else if(suffix==='/git/trees/'+tree+'?recursive=1')body=JSON.stringify({truncated:false,tree:manifest.objects.map((id:string)=>({type:'blob',mode:'100644',path:'objects/'+id+'/object.json',sha:'b'.repeat(40)}))});
  else if(suffix.startsWith('/git/trees/'))body=directories.get(suffix.slice('/git/trees/'.length));
  else if(suffix.startsWith('/git/blobs/'))body=blobs.get(suffix.slice('/git/blobs/'.length));
  const response=new Response(body??'',{status:body===undefined?404:200});
  return {ok:response.ok,status:response.status,headers:response.headers,body:response.body,redirected:false,url};
 };
 const owner=new AbortController();
 const source=await githubSource(fetch,'test/brain',owner.signal,{expectedPrivate:true,token:fake},'repo-42');
 const brain=(await openBrain(source))!;
 expect(brain.objects.size+brain.redirects.size).toBe(50000);
 expect(calls).not.toContain(base+'/git/trees/'+objectTree);
 const o=brain.objects.get('guide')!;
 expect((await fullObject(brain,o)).id).toBe('guide');
 const body=guide.content.find((c:{path:string})=>guideFiles.some(f=>f.path===c.path));
 expect(body).toBeDefined();
 const declaration=o.content.find(c=>c.path===body.path)!;
 expect(await content(brain,o,declaration)).toBe(indexed['objects/guide/'+body.path]);
 expect((await fullObject(brain,brain.objects.get('book')!)).data.editions).toBeDefined();
 const chapter=brain.objects.get('chapter')!;
 expect(await content(brain,chapter,chapter.content[0])).toBe(indexed['objects/chapter/body.md']);
 expect(calls.filter(x=>x===base+'/git/trees/'+objectTree)).toHaveLength(1);
 await expect(source.listPaths!()).rejects.toThrow('File browser limit exceeded');
 owner.abort();
 // Above the object-count ceiling, reject before requesting any index/tree.
 const over=JSON.parse(indexed['brain.json']);over.objects.push('one-too-many');
 const reads:string[]=[];
 await expect(openBrain(fixtureSource({...indexed,'brain.json':JSON.stringify(over)},'over','over',p=>reads.push(p)))).rejects.toThrow('Object budget exceeded');
 expect(reads).toEqual(['brain.json']);
},60000);
test('larger allowance applies only to objects tree, and still rejects oversized or incomplete listings',async()=>{
 const objectTree='c'.repeat(40),otherTree='d'.repeat(40);
 const root=JSON.stringify({truncated:false,tree:[{path:'objects',sha:objectTree,type:'tree',mode:'040000'},{path:'other',sha:otherTree,type:'tree',mode:'040000'}]});
 for(const [hash,body,expected] of [[objectTree,' '.repeat(20*1024*1024+1),'Response limit exceeded'],[otherTree,' '.repeat(2*1024*1024+1),'Response limit exceeded'],[objectTree,JSON.stringify({truncated:true,tree:[]}),'Directory incomplete']] as const){
  const m=mock(true,s=>s==='/git/trees/'+tree?{body:root}:s==='/git/trees/'+hash?{body}:undefined);
  const owner=new AbortController(),source=await githubSource(m.fetch,'test/brain',owner.signal,{expectedPrivate:true,token:fake});
  await expect(source.read((hash===objectTree?'objects':'other')+'/item')).rejects.toThrow(expected);
  owner.abort();
 }
});
test('declared alternate object directories can exceed the ordinary tree response limit',async()=>{
 const works='c'.repeat(40);
 const root=JSON.stringify({truncated:false,tree:[{path:'works',sha:works,type:'tree',mode:'040000'}]});
 const listing=' '.repeat(2*1024*1024)+JSON.stringify({truncated:false,tree:[]});
 const m=mock(true,s=>s==='/git/trees/'+tree?{body:root}:s==='/git/trees/'+works?{body:listing}:undefined);
 const owner=new AbortController(),source=await githubSource(m.fetch,'test/brain',owner.signal,{expectedPrivate:true,token:fake});
 source.declareObjectRoots!(new Set(['works']));
 expect(await source.has!('works/book/object.json')).toBe(false);
 owner.abort();
});

test('Sync follows the declared default branch even when only the branch name changes',async()=>{
 const sha='a'.repeat(64),tree='b'.repeat(64);
 const owner=new AbortController();
 for(const branch of ['trunk',"release/日本語+#&'"]){
  const query='/commits?per_page=1&sha='+encodeURIComponent(branch).replace(/'/g,'%27');
  const transport=mock(true,suffix=>{
   if(!suffix)return {body:JSON.stringify({id:42,private:true,full_name:'Test/Brain',default_branch:branch})};
   if(suffix===query)return {body:JSON.stringify([{sha,commit:{tree:{sha:tree}}}])};
  },'sha256');
  const source=await githubSource(transport.fetch,'test/brain',owner.signal,{expectedPrivate:true,token:fake});
  expect(transport.calls.map(c=>c.url)).toEqual([base,base+query,base+'/git/trees/'+tree]);
  expect(source.key).toBe('test/brain@'+sha);
  expect(snapshotStatus(source,123)).toEqual({defaultBranch:branch,commit:sha,openedAt:123});
 }
 owner.abort();
});

test('missing default branch stays unknown and a malformed label is never displayed',async()=>{
 for(const branch of [undefined,'bad\nbranch','bad\u202ebranch']){
  const transport=mock(true,suffix=>{
   if(!suffix)return {body:JSON.stringify({id:42,private:true,full_name:'Test/Brain',default_branch:branch})};
   if(suffix==='/commits?per_page=1')return {body:JSON.stringify([{sha:commit,commit:{tree:{sha:tree}}}])};
  });
  const owner=new AbortController();
  const opened=githubSource(transport.fetch,'test/brain',owner.signal,{expectedPrivate:true,token:fake});
  if(branch){
   await expect(opened).rejects.toThrow('Expected text');
   expect(transport.calls).toHaveLength(1);
  }else{
   const pinned=snapshotStatus(await opened,123);
   expect(pinned?.defaultBranch).toBeUndefined();
   expect(pinned?.commit).toBe(commit);
  }
  owner.abort();
 }
});

test('only explicit model requests use the larger limit, verify Git bytes and respect cancellation',async()=>{
 const body='x'.repeat(524289),sha=gitBlobId(utf8(body));
 let changed=false;
 const m=mock(true,suffix=>suffix==='/git/trees/'+tree?{body:JSON.stringify({truncated:false,tree:[{path:'model.glb',sha,type:'blob',mode:'100644',size:body.length}]})}:suffix==='/git/blobs/'+sha?{body:changed?'y'+body.slice(1):body}:undefined);
 const controller=new AbortController();
 const source=await githubSource(m.fetch,'test/brain',controller.signal,{token:fake,expectedPrivate:true});
 await expect(source.readBytes!('model.glb')).rejects.toThrow('too large');
 const cancelled=new AbortController();cancelled.abort();
 await expect(source.readModel!('model.glb',cancelled.signal)).rejects.toThrow();
 await expect(source.readModel!('model.glb',controller.signal,body.length-1)).rejects.toThrow();
 expect(m.calls.some(x=>x.url.includes('/blobs/'))).toBe(false);
 expect((await source.readModel!('model.glb',controller.signal)).length).toBe(body.length);
 changed=true;
 await expect(source.readModel!('model.glb',controller.signal)).rejects.toThrow('integrity');
 controller.abort();expect(source.modelSession?.aborted).toBe(true);
});
