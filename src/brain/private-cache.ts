import {checkRepositoryIdentity} from './source-registry';
import {utf8} from './model';
import {decodeUtf8} from '../core/config-input';
import {isGitObjectId} from './git-object-id';
const MAX=4*1024*1024;
// The native provider must implement AES-256-GCM with a fresh random 96-bit
// nonce per seal, 128-bit authentication tag, and the supplied AAD.
export type PrivateCipher={seal(data:Uint8Array,aad:Uint8Array):Promise<Uint8Array>;open(data:Uint8Array,aad:Uint8Array):Promise<Uint8Array>;destroy():Promise<void>};
export type PrivateCiphertextStore={read():Promise<Uint8Array|null>;replace(data:Uint8Array):Promise<void>;clear():Promise<void>};
export type PrivateCacheScope={repository:string;commit:string;account:string};
function context(s:PrivateCacheScope){
 const repository=checkRepositoryIdentity(undefined,s.repository);
 if(!isGitObjectId(s.commit)||!/^[1-9][0-9]{0,15}$/.test(s.account))throw Error('Invalid private cache scope');
 return utf8(JSON.stringify(['naikan-private-cache-v1',s.account,repository,s.commit]));
}
function live(signal:AbortSignal){if(signal.aborted)throw Error('Private cache session closed');}
// No app wiring: caller must create a session-scoped cipher only after live
// authorization. Store receives ciphertext only. No key derivation from token.
export function privateCacheSession(scope:PrivateCacheScope,signal:AbortSignal,cipher:PrivateCipher,store:PrivateCiphertextStore){
 live(signal);const aad=context(scope);let queue:Promise<unknown>=Promise.resolve(),closed=false,destroyed=false,closing:Promise<void>|undefined;
 function check(){if(closed)throw Error('Private cache session closed');live(signal);}
 function serial<T>(f:()=>Promise<T>){const next=queue.catch(()=>{}).then(f);queue=next;return next;}
 function close(){
  if(closing)return closing;closed=true;signal.removeEventListener('abort',abort);
  const attempt=serial(async()=>{try{if(!destroyed){await cipher.destroy();destroyed=true;}}finally{await store.clear();}});
  closing=attempt;void attempt.catch(()=>{if(closing===attempt)closing=undefined;});return attempt;
 }
 const abort=()=>{void close().catch(()=>{/* explicit close must report deletion failure */});};
 signal.addEventListener('abort',abort,{once:true});
 return {
  async save(value:string){
   check();if(value.length>MAX)throw Error('Private cache size limit');
   return serial(async()=>{check();const bytes=utf8(value);try{if(bytes.length>MAX)throw Error('Private cache size limit');const encrypted=await cipher.seal(bytes,aad);check();if(encrypted.length<28||encrypted.length>MAX+28)throw Error('Invalid private ciphertext');await store.replace(encrypted);check();}finally{bytes.fill(0);}});
  },
  async read(){
   check();return serial(async()=>{check();const raw=await store.read();check();if(raw===null)return null;if(raw.length<28||raw.length>MAX+28)throw Error('Invalid private ciphertext');const plain=await cipher.open(raw,aad);try{check();if(plain.length>MAX)throw Error('Private cache size limit');const value=decodeUtf8(plain);if(value===undefined)throw Error('Invalid private cache text');return value;}finally{plain.fill(0);}});
  },
  close
 };
}
