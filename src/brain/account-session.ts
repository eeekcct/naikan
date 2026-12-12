import {decodeAccount,encodeAccount,type Account,type AuthorizedRepository} from './account-core';
import type {Credentials,DeviceCode} from './device-flow-core';
import {beginAuthorization,finishAuthorization,renewAuthorization} from './device-flow';
import {accountClientId,readAccount,writeAccount,listAuthorized,openVerification} from './account-platform';
export {openVerification};
export const accountEnabled=/^[A-Za-z0-9_.-]{8,100}$/.test(accountClientId);
export type AccountView={signedIn:boolean;working:boolean;signingOut?:boolean;userCode?:string;repositories:AuthorizedRepository[];error?:string};
const platform={clientId:accountClientId,read:readAccount,write:writeAccount,begin:beginAuthorization,finish:finishAuthorization,renew:renewAuthorization,list:listAuthorized,now:Date.now};
export class AccountSession{
 private current:Account|null=null;
 private controller?:AbortController;
 private queue:Promise<unknown>=Promise.resolve();
 private generation=0;
 private erasing=false;
 private view:AccountView={signedIn:false,working:false,repositories:[]};
 constructor(private emit:(v:AccountView)=>void,private readonly io:typeof platform=platform){}
 private get enabled(){return /^[A-Za-z0-9_.-]{8,100}$/.test(this.io.clientId);}
 private publish(p:Partial<AccountView>){this.view={...this.view,...p};this.emit(this.view);}
 private serialize<T>(run:()=>Promise<T>):Promise<T>{const next=this.queue.catch(()=>{}).then(run);this.queue=next;return next;}
 private check(g:number){if(g!==this.generation)throw Error('GitHub operation canceled');}
 private async store(c:Credentials,g:number){this.check(g);const a:Account={version:1,clientId:this.io.clientId,credentials:c};await this.serialize(async()=>{this.check(g);try{await this.io.write(encodeAccount(a));}catch{this.current=null;try{await this.io.write('null');}catch{/* failure is surfaced; explicit sign-out can retry */}throw Error('Could not save GitHub login');}if(g!==this.generation){this.current=null;await this.io.write('null');throw Error('GitHub operation canceled');}this.current=a;});this.check(g);}
 private begin(){this.controller?.abort();const c=new AbortController();this.controller=c;const g=++this.generation;this.publish({working:true,error:undefined,userCode:undefined,repositories:[]});return {c,g};}
 private async token(g:number,signal:AbortSignal){this.check(g);const a=this.current;if(!a)throw Error('Sign in to GitHub first');if(a.credentials.expiresAt>this.io.now()+60000)return a.credentials.accessToken;const next=await this.io.renew(this.io.clientId,a.credentials,signal);await this.store(next,g);return next.accessToken;}
 private async list(g:number,signal:AbortSignal){const token=await this.token(g,signal),repositories=await this.io.list(token,signal);this.check(g);this.publish({signedIn:true,repositories,working:false,userCode:undefined});}
 private failure(g:number,message:string){if(g===this.generation)this.publish({working:false,userCode:undefined,error:message,signedIn:!!this.current,repositories:[]});}
 async restore(){if(!this.enabled)return;const {g,c}=this.begin();try{const raw=await this.serialize(this.io.read);this.check(g);this.current=decodeAccount(raw,this.io.clientId);if(this.current)await this.list(g,c.signal);else this.publish({working:false,signedIn:false});}catch{this.failure(g,'Could not restore GitHub login. Sign out and authorize again.');}}
 async login(){if(!this.enabled||this.view.working||this.current)return;const {g,c}=this.begin();try{const code:DeviceCode=await this.io.begin(this.io.clientId,c.signal);this.check(g);this.publish({userCode:code.userCode});const credentials=await this.io.finish(this.io.clientId,code,c.signal);await this.store(credentials,g);await this.list(g,c.signal);}catch{this.failure(g,'GitHub authorization did not complete. Retry or sign out.');}}
 async reload(){if(!this.current||this.view.working)return;const {g,c}=this.begin();try{await this.list(g,c.signal);}catch{this.failure(g,'Could not verify GitHub access. Sign out and authorize again if needed.');}}
 async authorize(identity:string,signal:AbortSignal){if(this.view.working||!this.view.repositories.some(r=>r.identity===identity))throw Error('Choose an authorized repository first');
 const {g,c}=this.begin();const abort=()=>c.abort();signal.addEventListener('abort',abort,{once:true});if(signal.aborted)abort();
 try{const token=await this.token(g,c.signal),repositories=await this.io.list(token,c.signal);this.check(g);if(signal.aborted)throw Error('Canceled');const repo=repositories.find(r=>r.identity===identity);if(!repo)throw Error('Repository access removed');this.publish({working:false,signedIn:true,repositories});return {repo,token,expiresAt:this.current!.credentials.expiresAt};}catch{this.failure(g,'Could not verify selected repository');throw Error('Could not verify selected repository');}finally{signal.removeEventListener('abort',abort);}
 }
 cancel(){if(this.erasing)return;this.controller?.abort();this.generation++;this.publish({working:false,userCode:undefined,repositories:[],signedIn:!!this.current,error:'GitHub operation canceled'});}
 async logout(){if(this.erasing)return;this.cancel();this.erasing=true;this.current=null;const g=this.generation;this.publish({signedIn:false,working:true,signingOut:true,error:undefined});try{await this.serialize(()=>this.io.write('null'));this.check(g);this.publish({working:false,signingOut:false});}catch{if(g===this.generation)this.publish({working:false,signingOut:false,error:'Could not erase saved login. Retry sign out before closing the app.'});}finally{this.erasing=false;}}
 dispose(){this.controller?.abort();this.generation++;this.current=null;}
}
