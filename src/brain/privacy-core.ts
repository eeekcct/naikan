export interface PrivacyBridge {
 arm(expiresAt:number):Promise<string>;
 ticket(lease:string):Promise<number>;
 release(lease:string,epoch:number):Promise<boolean>;
 seal(lease:string):Promise<void>;
}
export type PrivacyLease={bridge:PrivacyBridge;id:Promise<string>;owner:AbortSignal};
export function armPrivacy(bridge:PrivacyBridge,owner:AbortSignal,expiresAt:number):PrivacyLease {
 const id=bridge.arm(expiresAt),lease={bridge,id,owner};
 const seal=()=>{void id.then(value=>bridge.seal(value)).catch(()=>{});};
 if(owner.aborted)seal();else owner.addEventListener('abort',seal,{once:true});
 return lease;
}
export async function privacyTicket(lease:PrivacyLease,signal:AbortSignal):Promise<number>{
 if(signal.aborted||lease.owner.aborted)return -1;
 const epoch=await lease.bridge.ticket(await lease.id);
 return signal.aborted||lease.owner.aborted?-1:epoch;
}
export async function releasePrivacy(lease:PrivacyLease,epoch:number,signal:AbortSignal):Promise<boolean>{
 const id=await lease.id;
 if(epoch<0||signal.aborted||lease.owner.aborted)return false;
 return lease.bridge.release(id,epoch);
}

export type PrivacyActivityState={revision:number;active:boolean};
export interface PrivacyActivityBridge extends PrivacyBridge {
 activityState():Promise<PrivacyActivityState>;
 addListener(event:'onPrivacyActivityChanged',listener:(state:PrivacyActivityState)=>void):{remove():void};
}
// Subscribe before reading the snapshot: a delayed snapshot must not override
// a newer lifecycle event. Each newer revision invalidates the old check even
// if pause/resume were coalesced and both observations report active.
export function observePrivacyActivity(bridge:PrivacyActivityBridge,onState:(state:PrivacyActivityState)=>void,onError:()=>void){
 let live=true,revision=-1;
 function apply(state:PrivacyActivityState){
  if(!live)return;
  if(!Number.isSafeInteger(state.revision)||state.revision<0||typeof state.active!=='boolean'){onError();return;}
  if(state.revision<=revision)return;
  revision=state.revision;onState(state);
 }
 const sub=bridge.addListener('onPrivacyActivityChanged',apply);
 async function refresh(){try{apply(await bridge.activityState());}catch{if(live)onError();}}
 void refresh();
 return {refresh,stop(){live=false;sub.remove();}};
}
