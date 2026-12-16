import {test,expect} from 'bun:test';
import {AccountSession,type AccountView} from '../src/brain/account-session';
import {decodeAccount,encodeAccount,authorizedRepositories} from '../src/brain/account-core';
import type {GitHubFetch} from '../src/brain/github-source';
import {VERIFY_URL,type Credentials,type DeviceCode} from '../src/brain/device-flow-core';
const clientId='Iv1.synthetic123',now=1000000;
const tokens:Credentials={accessToken:'ghu_'+'A'.repeat(36),refreshToken:'ghr_'+'B'.repeat(36),expiresAt:now+28800000,refreshExpiresAt:now+15897600000};
const next={...tokens,accessToken:'ghu_'+'C'.repeat(36),refreshToken:'ghr_'+'D'.repeat(36)};
const repo={name:'owner/brain',identity:'repo-42',private:true};
const code:DeviceCode={deviceCode:'D'.repeat(40),userCode:'ABCD-EFGH',verificationUri:VERIFY_URL,interval:5,expiresAt:now+900000};
function setup(raw:string|null=null){
 let value=raw,view:AccountView={signedIn:false,working:false,repositories:[]};
 const io={clientId,read:async()=>value,write:async(v:string)=>{value=v;},begin:async()=>code,finish:async()=>tokens,renew:async()=>next,list:async()=>[repo],now:()=>now};
 const account=new AccountSession(v=>{view=v;},io);
 return {account,io,get value(){return value;},get view(){return view;}};
}
test('login persists a token pair, selected repository is checked and local logout clears it',async()=>{const m=setup();await m.account.login();expect(m.view.signedIn).toBe(true);expect(m.view.repositories).toEqual([repo]);expect(decodeAccount(m.value,clientId)?.credentials).toEqual(tokens);expect(JSON.stringify(m.view)).not.toContain(tokens.accessToken);expect((await m.account.authorize(repo.identity,new AbortController().signal)).repo).toEqual(repo);m.io.list=async()=>[];await expect(m.account.authorize(repo.identity,new AbortController().signal)).rejects.toThrow('Could not verify');await m.account.logout();expect(m.value).toBe('null');expect(m.view.signedIn).toBe(false);});
test('restore refreshes expired access pair and replaces it in one write',async()=>{const m=setup(encodeAccount({version:1,clientId,credentials:{...tokens,expiresAt:now-1}}));await m.account.restore();expect(m.view.signedIn).toBe(true);expect(decodeAccount(m.value,clientId)?.credentials).toEqual(next);expect(()=>decodeAccount(m.value,'different')).toThrow();});
test('logout during credential write cannot leave a restorable login',async()=>{const m=setup();let release!:()=>void,started!:()=>void;const entered=new Promise<void>(r=>{started=r;});const write=m.io.write;m.io.write=async(v:string)=>{if(v!=='null'){started();await new Promise<void>(r=>{release=r;});}await write(v);};const login=m.account.login();await entered;const logout=m.account.logout();release();await Promise.all([login,logout]);expect(m.value).toBe('null');expect(m.view.signedIn).toBe(false);});
test('canceled login does not persist a late token response',async()=>{const m=setup();let release!:()=>void,started!:()=>void;const entered=new Promise<void>(r=>{started=r;});m.io.finish=async()=>{started();await new Promise<void>(r=>{release=r;});return tokens;};const login=m.account.login();await entered;m.account.cancel();release();await login;expect(m.value).toBeNull();expect(m.view.signedIn).toBe(false);});
test('repository discovery restricts both public and private repositories to read-only installations',async()=>{const urls:string[]=[];const fetch:GitHubFetch=async(url,request)=>{urls.push(url);expect(request.headers.Authorization).toBe('Bearer '+tokens.accessToken);expect(request.redirect).toBe('error');const data=url.includes('/repositories?')?{repositories:[{id:42,private:true,full_name:'Owner/Brain'},{id:43,private:false,full_name:'Owner/Public'}]}:{installations:[{id:1,permissions:{contents:'read',metadata:'read'}},{id:2,permissions:{contents:'write',metadata:'read'}},{id:3,permissions:{contents:'read',metadata:'read',issues:'read'}}]};const r=new Response(JSON.stringify(data));return {ok:true,status:200,headers:r.headers,body:r.body,url,redirected:false};};expect(await authorizedRepositories(fetch,tokens.accessToken,new AbortController().signal)).toEqual([repo,{name:'owner/public',identity:'repo-43',private:false}]);expect(urls).toEqual(['https://api.github.com/user/installations?per_page=100&page=1','https://api.github.com/user/installations/1/repositories?per_page=100&page=1']);});

test('sign-out cannot be canceled while secure storage is being erased',async()=>{const m=setup();await m.account.login();let release!:()=>void,started!:()=>void;const entered=new Promise<void>(r=>{started=r;});const write=m.io.write;m.io.write=async(v:string)=>{if(v==='null'){started();await new Promise<void>(r=>{release=r;});}await write(v);};const logout=m.account.logout();await entered;m.account.cancel();expect(m.view.signingOut).toBe(true);await m.account.login();release();await logout;expect(m.value).toBe('null');expect(m.view.signedIn).toBe(false);expect(m.view.working).toBe(false);});
test('failed rotation persistence attempts to erase stale credentials',async()=>{const m=setup(encodeAccount({version:1,clientId,credentials:{...tokens,expiresAt:now-1}}));const write=m.io.write;m.io.write=async(v:string)=>{if(v!=='null')throw Error('storage failed');await write(v);};await m.account.restore();expect(m.value).toBe('null');expect(m.view.signedIn).toBe(false);expect(m.view.error).toBeDefined();});

test('user-supplied Client ID is stored, restored, and old credentials are erased before changing it',async()=>{
 let id:string|null=null,raw:string|null=null,view:AccountView={signedIn:false,working:false,repositories:[]};const ids:string[]=[],writes:string[]=[];
 const io={clientId:'',readClient:async()=>id,writeClient:async(v:string)=>{writes.push('id:'+v);id=v||null;},read:async()=>raw,write:async(v:string)=>{writes.push('account:'+v);raw=v;},begin:async(v:string)=>{ids.push(v);return code;},finish:async()=>tokens,renew:async()=>next,list:async()=>[repo],now:()=>now};
 const a=new AccountSession(v=>{view=v;},io);await a.restore();await a.login();expect(ids).toEqual([]);
 await a.configure(clientId);await a.login();expect(view.signedIn).toBe(true);expect(ids).toEqual([clientId]);expect(decodeAccount(raw,clientId)?.credentials).toEqual(tokens);
 writes.length=0;await a.configure('Iv1.otherSynthetic');expect(writes).toEqual(['account:null','id:Iv1.otherSynthetic']);expect(view.signedIn).toBe(false);expect(view.repositories).toEqual([]);
 const b=new AccountSession(v=>{view=v;},io);await b.restore();expect(view.clientId).toBe('Iv1.otherSynthetic');expect(view.signedIn).toBe(false);await b.login();expect(ids.at(-1)).toBe('Iv1.otherSynthetic');
 await b.configure('');expect(await io.readClient()).toBeNull();expect(await io.read()).toBe('null');expect(view.signedIn).toBe(false);
});
test('failed erasure blocks authorization until configuration is retried',async()=>{
 let id=clientId,raw:string|null=encodeAccount({version:1,clientId,credentials:tokens}),fail=true,view:AccountView={signedIn:false,working:false,repositories:[]};let begins=0;
 const io={clientId:'',readClient:async()=>id,writeClient:async(v:string)=>{id=v;},read:async()=>raw,write:async(v:string)=>{if(fail)throw Error('write failed');raw=v;},begin:async()=>{begins++;return code;},finish:async()=>tokens,renew:async()=>next,list:async()=>[repo],now:()=>now};
 const a=new AccountSession(v=>{view=v;},io);await a.restore();await a.configure('Iv1.otherSynthetic');expect(view.configurationBlocked).toBe(true);expect(id).toBe(clientId);await a.login();expect(begins).toBe(0);fail=false;await a.configure('Iv1.otherSynthetic');expect(view.configurationBlocked).toBe(false);await a.login();expect(begins).toBe(1);
});

test('invalid input does not erase login or persist a PAT as a client ID',async()=>{
 let id=clientId,writes=0,view:AccountView={signedIn:false,working:false,repositories:[]};
 const io={clientId:'',readClient:async()=>id,writeClient:async(v:string)=>{id=v;},read:async()=>encodeAccount({version:1,clientId,credentials:tokens}),write:async()=>{writes++;},begin:async()=>code,finish:async()=>tokens,renew:async()=>next,list:async()=>[repo],now:()=>now};
 const a=new AccountSession(v=>{view=v;},io);await a.restore();await a.configure('ghp_'+'A'.repeat(36));expect(view.signedIn).toBe(true);expect(view.error).toBe('Invalid GitHub App Client ID');expect(writes).toBe(0);expect(id).toBe(clientId);
});

test('a repository removed from the app installation cannot be authorized, even if public',async()=>{const m=setup();const publicRepo={name:'owner/public',identity:'repo-43',private:false};m.io.list=async()=>[publicRepo];await m.account.login();expect(m.view.repositories).toEqual([publicRepo]);m.io.list=async()=>[];await expect(m.account.authorize(publicRepo.identity,new AbortController().signal)).rejects.toThrow('Could not verify');});

test('unlisted public repository cannot start authorization or reach repository transport',async()=>{const m=setup();await m.account.login();let calls=0;m.io.list=async()=>{calls++;return [repo];};await expect(m.account.authorize('repo-999',new AbortController().signal)).rejects.toThrow('Choose an authorized repository');expect(calls).toBe(0);});

test('successful empty inventory is distinct from unavailable inventory',async()=>{const m=setup();await m.account.login();expect(m.view.inventory).toBe('ready');m.io.list=async()=>[];await m.account.reload();expect(m.view.inventory).toBe('ready');expect(m.view.repositories).toEqual([]);m.io.list=async()=>{throw Error('network')};await m.account.reload();expect(m.view.inventory).toBe('unavailable');expect(m.view.repositories).toEqual([]);});
test('opening a snapshot uses current repository metadata and the original expiry',async()=>{
 const m=setup();await m.account.login();
 const updated={...repo,private:false};
 m.io.list=async()=>[updated];
 const snapshot=await m.account.authorize(repo.identity,new AbortController().signal);
 expect(snapshot.repo).toEqual(updated);
 expect(snapshot.expiresAt).toBe(tokens.expiresAt);
 expect(m.view.repositories).toEqual([updated]);
});
test('late repository authorization cannot republish after logout',async()=>{
 const m=setup();await m.account.login();
 let release!:()=>void,entered!:()=>void;
 const started=new Promise<void>(r=>{entered=r});
 m.io.list=async()=>{entered();await new Promise<void>(r=>{release=r});return [repo];};
 const check=m.account.authorize(repo.identity,new AbortController().signal);
 await started;await m.account.logout();release();
 await expect(check).rejects.toThrow('Could not verify');
 expect(m.view.signedIn).toBe(false);expect(m.view.repositories).toEqual([]);
});

test('connect starts device flow only after saving a valid client ID',async()=>{
 const calls:string[]=[];
 const io={...setup().io,clientId:'',readClient:async()=>null,writeClient:async(id:string)=>{calls.push('save '+id);},begin:async(id:string)=>{calls.push('begin '+id);return code;}};
 const a=new AccountSession(()=>{},io);await a.restore();
 await a.signInWithClient('123');expect(calls).toEqual([]);
 await a.signInWithClient(clientId);expect(calls).toEqual(['save '+clientId,'begin '+clientId]);
 await a.logout();calls.length=0;
 io.writeClient=async()=>{throw Error('storage')};
 await a.signInWithClient('Iv1.differentApp');expect(calls).toEqual([]);
});

test('canceling a repository check clears progress without reporting permission failure',async()=>{
 const m=setup();
 await m.account.login();
 let signal!:()=>void,release!:()=>void;
 const started=new Promise<void>(r=>{signal=r;});
 m.io.list=async()=>{signal();await new Promise<void>(r=>{release=r;});return [repo];};
 const c=new AbortController(),request=m.account.authorize(repo.identity,c.signal);
 await started;c.abort();release();
 await expect(request).rejects.toThrow();
 expect(m.view.working).toBe(false);
 expect(m.view.error).toBeUndefined();
 expect(m.view.repositories).toEqual([repo]);
});
test('refresh checks membership and never accepts a changed identity or visibility',async()=>{
 const m=setup();
 await m.account.login();
 const signal=new AbortController().signal;
 expect(await m.account.verifyOpen(repo,signal)).toBe(tokens.accessToken);
 m.io.list=async()=>[{...repo,private:false}];
 await expect(m.account.verifyOpen(repo,signal)).rejects.toThrow();
 m.io.list=async()=>[];
 await expect(m.account.verifyOpen(repo,signal)).rejects.toThrow();
});
