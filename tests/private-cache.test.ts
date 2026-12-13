import {expect,test} from 'bun:test';
import {createCipheriv,createDecipheriv,randomBytes} from 'node:crypto';
import {Buffer} from 'node:buffer';
import {privateCacheSession,type PrivateCipher,type PrivateCiphertextStore} from '../src/brain/private-cache';
const scope={repository:'repo-1',commit:'a'.repeat(40),account:'42'};
function harness(){
 const key=randomBytes(32);let disk:Uint8Array|null=null,destroyed=false;
 const cipher:PrivateCipher={async seal(data,aad){const iv=randomBytes(12),c=createCipheriv('aes-256-gcm',key,iv);c.setAAD(aad);return new Uint8Array(Buffer.concat([iv,c.update(data),c.final(),c.getAuthTag()]));},async open(data,aad){const d=createDecipheriv('aes-256-gcm',key,data.subarray(0,12));d.setAAD(aad);d.setAuthTag(data.subarray(-16));return new Uint8Array(Buffer.concat([d.update(data.subarray(12,-16)),d.final()]));},async destroy(){key.fill(0);destroyed=true;}};
 const store:PrivateCiphertextStore={async read(){return disk?.slice()??null;},async replace(v){disk=v.slice();},async clear(){disk=null;}};
 return {cipher,store,raw:()=>disk,destroyed:()=>destroyed};
}
test('authenticated ciphertext binds account, repo and commit',async()=>{
 const h=harness(),signal=new AbortController().signal,s=privateCacheSession(scope,signal,h.cipher,h.store);await s.save('secret');expect(await s.read()).toBe('secret');expect(Buffer.from(h.raw()!).includes(Buffer.from('secret'))).toBe(false);
 const first=h.raw()!.slice();await s.save('secret');expect(h.raw()).not.toEqual(first);
 const other=privateCacheSession({...scope,account:'43'},signal,h.cipher,h.store);await expect(other.read()).rejects.toThrow();
 const damaged=h.raw()!.slice();damaged[13]^=1;await h.store.replace(damaged);await expect(s.read()).rejects.toThrow();
 await s.close();expect(h.raw()).toBeNull();expect(h.destroyed()).toBe(true);await expect(s.read()).rejects.toThrow('closed');
});
test('abort prevents publication and queues erasure after in-flight encryption',async()=>{
 const h=harness(),ctrl=new AbortController(),seal=h.cipher.seal;let release!:()=>void,entered!:()=>void;const gate=new Promise<void>(r=>{release=r;}),started=new Promise<void>(r=>{entered=r;});
 h.cipher.seal=async(d,a)=>{entered();await gate;return seal(d,a);};
 const s=privateCacheSession(scope,ctrl.signal,h.cipher,h.store),pending=s.save('secret');await started;ctrl.abort();release();await expect(pending).rejects.toThrow();await s.close();expect(h.raw()).toBeNull();expect(h.destroyed()).toBe(true);
});

test('failed erasure remains retryable without reopening the closed session',async()=>{
 const h=harness(),ctrl=new AbortController(),s=privateCacheSession(scope,ctrl.signal,h.cipher,h.store);await s.save('secret');
 const clear=h.store.clear;let fail=true;h.store.clear=async()=>{if(fail)throw Error('disk deletion failed');await clear();};
 await expect(s.close()).rejects.toThrow('disk deletion failed');expect(h.destroyed()).toBe(true);
 await expect(s.read()).rejects.toThrow('closed');fail=false;await s.close();expect(h.raw()).toBeNull();
});

test('SHA-256 private cache scope remains bound to the full commit and does not accept a shortened ID',async()=>{const h=harness(),signal=new AbortController().signal,commit='b'.repeat(64),s=privateCacheSession({...scope,commit},signal,h.cipher,h.store);await s.save('synthetic');expect(await s.read()).toBe('synthetic');const other=privateCacheSession({...scope,commit:commit.slice(0,40)},signal,h.cipher,h.store);await expect(other.read()).rejects.toThrow();await s.close();});
