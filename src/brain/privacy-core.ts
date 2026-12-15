export interface PrivacyBridge {
 arm(expiresAt:number):Promise<string>;
 ticket(lease:string):Promise<number>;
 release(lease:string,epoch:number):Promise<boolean>;
 seal(lease:string):Promise<void>;
}
export type PrivacyLease={bridge:PrivacyBridge;id:Promise<string>;owner:AbortSignal;stopCancel?:()=>void};
export interface OpeningEvents {
 addListener(event:'onOpeningCancelled',listener:(event:{id:string})=>void):{remove():void};
}
// Listen before the native cover can appear. An old event may arrive while
// the next arm is in flight, so match both its lease and its live controller.
export function armOpening(bridge:PrivacyBridge & OpeningEvents,owner:AbortSignal,expiresAt:number,cancel:()=>void):PrivacyLease {
 let live=true;
 let lease:PrivacyLease;
 const sub=bridge.addListener('onOpeningCancelled',event=>{
  if(!live||!lease)return;
  void lease.id.then(id=>{
   if(live&&!owner.aborted&&id===event.id){stop();cancel();}
  },()=>{});
 });
 function stop(){
  if(!live)return;
  live=false;sub.remove();owner.removeEventListener('abort',stop);
 }
 try{
  lease=armPrivacy(bridge,owner,expiresAt);
  lease.stopCancel=stop;
  if(owner.aborted)stop();else owner.addEventListener('abort',stop,{once:true});
  void lease.id.catch(stop);
  return lease;
 }catch(error){stop();throw error;}
}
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
 const released=await lease.bridge.release(id,epoch);
 if(released)lease.stopCancel?.();
 return released;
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

// Rebind the existing reader locally. A new lifecycle revision supersedes
// pending native calls even if pause and resume arrived as a single event.
export function watchPrivacyLease(bridge:PrivacyActivityBridge,lease:PrivacyLease,onClosed:()=>void){
 let current:AbortController|undefined;
 const activity=observePrivacyActivity(bridge,state=>{
  current?.abort();
  if(!state.active||lease.owner.aborted)return;
  current=new AbortController();
  void reveal(current.signal);
 },onClosed);
 async function reveal(signal:AbortSignal){
  try{
   const epoch=await privacyTicket(lease,signal);
   if(epoch>=0&&await releasePrivacy(lease,epoch,signal))return;
  }catch{/* A replaced Activity can also reject a pending native operation. */}
  if(signal.aborted||lease.owner.aborted)return;
  // A newer native revision can precede its event. Refresh before treating
  // a rejected ticket as expiry or loss of the current reader.
  await activity.refresh();
  if(!signal.aborted&&!lease.owner.aborted)onClosed();
 }
 return ()=>{current?.abort();activity.stop();};
}
