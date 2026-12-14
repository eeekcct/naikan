import type {AuthorizationResult} from './authorization-monitor';
import {decodeAccount,encodeAccount,type Account,type AuthorizedRepository} from './account-core';
import type {Credentials,DeviceCode} from './device-flow-core';
import {beginAuthorization,finishAuthorization,renewAuthorization} from './device-flow';
import {accountAvailable,readClientId,writeClientId,readAccount,writeAccount,listAuthorized,openVerification,copyVerificationCode} from './account-platform';
import {normalizeClientId} from './client-id';
export {openVerification,copyVerificationCode,accountAvailable};
export type AccountView={clientId?:string;configurationReady?:boolean;configurationBlocked?:boolean;signedIn:boolean;working:boolean;signingOut?:boolean;userCode?:string;repositories:AuthorizedRepository[];inventory?:'idle'|'checking'|'ready'|'unavailable';error?:string};
const platform={clientId:'',readClient:readClientId,writeClient:writeClientId,read:readAccount,write:writeAccount,begin:beginAuthorization,finish:finishAuthorization,renew:renewAuthorization,list:listAuthorized,now:Date.now};
type AccountIO=Omit<typeof platform,'readClient'|'writeClient'>&{readClient?:typeof readClientId;writeClient?:typeof writeClientId};
class RepositoryRemoved extends Error{}
export class AccountSession{
 private current:Account|null=null;
 private controller?:AbortController;
 private queue:Promise<unknown>=Promise.resolve();
 private generation=0;
 private erasing=false;
 private clientId='';
 private configurationReady=false;
 private configurationBlocked=false;
 private view:AccountView={signedIn:false,working:false,repositories:[]};
 constructor(private emit:(v:AccountView)=>void,private readonly io:AccountIO=platform){this.clientId=io.clientId;this.configurationReady=!io.readClient;}
 private get enabled(){return this.configurationReady&&!this.configurationBlocked&&!!this.clientId;}
 private publish(p:Partial<AccountView>){this.view={...this.view,...p};this.emit(this.view);}
 private serialize<T>(run:()=>Promise<T>):Promise<T>{const next=this.queue.catch(()=>{}).then(run);this.queue=next;return next;}
 private check(g:number){if(g!==this.generation)throw Error('GitHub operation canceled');}
 private async store(c:Credentials,g:number){this.check(g);const a:Account={version:1,clientId:this.clientId,credentials:c};await this.serialize(async()=>{this.check(g);try{await this.io.write(encodeAccount(a));}catch{this.current=null;try{await this.io.write('null');}catch{/* failure is surfaced; explicit sign-out can retry */}throw Error('Could not save GitHub login');}if(g!==this.generation){this.current=null;await this.io.write('null');throw Error('GitHub operation canceled');}this.current=a;});this.check(g);}
 private begin(){this.controller?.abort();const c=new AbortController();this.controller=c;const g=++this.generation;this.publish({working:true,error:undefined,userCode:undefined,repositories:[],inventory:'checking'});return {c,g};}
 private async token(g:number,signal:AbortSignal){this.check(g);const a=this.current;if(!a)throw Error('Sign in to GitHub first');if(a.credentials.expiresAt>this.io.now()+60000)return a.credentials.accessToken;const next=await this.io.renew(this.clientId,a.credentials,signal);await this.store(next,g);return next.accessToken;}
 private async list(g:number,signal:AbortSignal){const token=await this.token(g,signal),repositories=await this.io.list(token,signal);this.check(g);this.publish({signedIn:true,repositories,inventory:'ready',working:false,userCode:undefined});}
 private failure(g:number,message:string){if(g===this.generation)this.publish({working:false,userCode:undefined,error:message,signedIn:!!this.current,repositories:[],inventory:'unavailable'});}
 async restore(){
  if(this.io.readClient){
   const {g}=this.begin();this.erasing=true;
   try{const raw=await this.serialize(this.io.readClient);this.check(g);this.clientId=raw?normalizeClientId(raw):'';this.configurationReady=true;this.publish({clientId:this.clientId,configurationReady:true,working:false});}
   catch{if(g===this.generation){this.clientId='';this.configurationReady=true;this.configurationBlocked=true;this.publish({clientId:'',configurationReady:true,configurationBlocked:true,working:false,error:'Could not load GitHub App Client ID. Save it again.'});}return;}
   finally{this.erasing=false;}
  }
  if(!this.enabled)return;const {g,c}=this.begin();try{const raw=await this.serialize(this.io.read);this.check(g);this.current=decodeAccount(raw,this.clientId);if(this.current)await this.list(g,c.signal);else this.publish({working:false,signedIn:false,inventory:'idle'});}catch{this.failure(g,'Could not restore GitHub login. Sign out and authorize again.');}
 }
 async configure(value:string){
  if(!this.configurationReady||this.view.working||this.erasing||!this.io.writeClient)return;
  let id:string;try{id=value.trim()?normalizeClientId(value):'';}catch{this.publish({error:'Invalid GitHub App Client ID'});return;}
  if(id===this.clientId&&!this.configurationBlocked&&id)return;
  // Abort old flow and invalidate credentials before publishing or persisting another ID.
  this.controller?.abort();const g=++this.generation;this.erasing=true;this.current=null;this.configurationBlocked=true;
  this.publish({working:true,signingOut:true,signedIn:false,userCode:undefined,repositories:[],inventory:'idle',configurationBlocked:true,error:undefined});
  try{
   await this.serialize(async()=>{await this.io.write('null');this.check(g);await this.io.writeClient!(id);this.check(g);});
   this.clientId=id;this.configurationBlocked=false;
   this.publish({clientId:id,configurationBlocked:false,working:false,signingOut:false});
  }catch{if(g===this.generation)this.publish({working:false,signingOut:false,error:'Could not change GitHub App Client ID. Retry saving before signing in.'});}
  finally{this.erasing=false;}
 }
 async signInWithClient(value:string){
 if(this.current||this.view.working||this.erasing||!this.configurationReady)return;
 let id:string;
 try{id=normalizeClientId(value);}catch{this.publish({error:'Invalid GitHub App Client ID'});return;}
 const generation=this.generation;
 const changed=this.clientId!==id||this.configurationBlocked;
 if(changed)await this.configure(id);
 if(this.generation===generation+Number(changed)&&this.enabled&&this.clientId===id)await this.login();
 }
 async login(){if(!this.enabled||this.erasing||this.view.working||this.current)return;const {g,c}=this.begin();try{const code:DeviceCode=await this.io.begin(this.clientId,c.signal);this.check(g);this.publish({userCode:code.userCode});const credentials=await this.io.finish(this.clientId,code,c.signal);await this.store(credentials,g);await this.list(g,c.signal);}catch{this.failure(g,'GitHub authorization did not complete. Retry or sign out.');}}
 async reload(){if(!this.enabled||this.erasing||!this.current||this.view.working)return;const {g,c}=this.begin();try{await this.list(g,c.signal);}catch{this.failure(g,'Could not verify GitHub access. Sign out and authorize again if needed.');}}
 async authorize(identity:string,signal:AbortSignal){if(!this.enabled||this.erasing||this.view.working||!this.view.repositories.some(r=>r.identity===identity))throw Error('Choose an authorized repository first');
 const {g,c}=this.begin();const abort=()=>c.abort();signal.addEventListener('abort',abort,{once:true});if(signal.aborted)abort();
 try{
  const token=await this.token(g,c.signal),repositories=await this.io.list(token,c.signal);this.check(g);if(signal.aborted)throw Error('Canceled');
  const repo=repositories.find(r=>r.identity===identity);
  this.publish({working:false,signedIn:true,repositories,inventory:'ready',error:repo?undefined:'Repository access or visibility changed.'});
  if(!repo)throw new RepositoryRemoved();
  return {repo,token,expiresAt:this.current!.credentials.expiresAt};
 }catch(e){if(!(e instanceof RepositoryRemoved))this.failure(g,'Could not verify selected repository');throw Error('Could not verify selected repository');}finally{signal.removeEventListener('abort',abort);}
 }
 // Revalidate using the current snapshot's token. Never refresh underneath a
 // published snapshot; its own expiry still ends the session.
 async revalidate(expected:AuthorizedRepository,signal:AbortSignal):Promise<AuthorizationResult>{
  const g=this.generation,a=this.current;
  if(signal.aborted||!this.enabled||this.erasing||this.view.working||!a||a.credentials.expiresAt<=this.io.now())return 'unavailable';
  try{
   const repositories=await this.io.list(a.credentials.accessToken,signal);
   if(signal.aborted||g!==this.generation||this.current!==a||this.view.working)return 'unavailable';
   const match=repositories.find(r=>r.identity===expected.identity),valid=!!match&&match.name===expected.name&&match.private===expected.private;
   this.publish({repositories,inventory:'ready',error:valid?undefined:'Repository access or visibility changed.'});
   return valid?'valid':'removed';
  }catch{
   if(!signal.aborted&&g===this.generation&&this.current===a&&!this.view.working)this.invalidateInventory();
   return 'unavailable';
  }
 }
 invalidateInventory(){if(!this.view.working&&this.current)this.publish({repositories:[],inventory:'unavailable',error:'Could not verify GitHub access. Check your connection and retry.'});}
 cancel(){if(this.erasing)return;this.controller?.abort();this.generation++;this.publish({working:false,userCode:undefined,repositories:[],inventory:'idle',signedIn:!!this.current,error:'GitHub operation canceled'});}
 async logout(){if(this.erasing)return;this.cancel();this.erasing=true;this.current=null;const g=this.generation;this.publish({signedIn:false,working:true,signingOut:true,error:undefined});try{await this.serialize(()=>this.io.write('null'));this.check(g);this.publish({working:false,signingOut:false});}catch{if(g===this.generation)this.publish({working:false,signingOut:false,error:'Could not erase saved login. Retry sign out before closing the app.'});}finally{this.erasing=false;}}
 dispose(){this.controller?.abort();this.generation++;this.current=null;}
}
