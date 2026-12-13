export interface PrivacyBridge {
 arm():Promise<string>;
 ticket(lease:string):Promise<number>;
 release(lease:string,epoch:number):Promise<boolean>;
 seal(lease:string):Promise<void>;
 clear(lease:string):Promise<boolean>;
}
export type PrivacyLease={bridge:PrivacyBridge;id:Promise<string>;owner:AbortSignal};
export function armPrivacy(bridge:PrivacyBridge,owner:AbortSignal):PrivacyLease {
 const id=bridge.arm(),lease={bridge,id,owner};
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
