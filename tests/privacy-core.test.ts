import {test,expect} from 'bun:test';
import {armOpening,armPrivacy,privacyTicket,releasePrivacy,observePrivacyActivity,watchPrivacyLease,type PrivacyActivityBridge,type PrivacyActivityState,type PrivacyBridge} from '../src/brain/privacy-core';
function native(){
 let id=0,epoch=0,active='',covered=false;
 const bridge:PrivacyBridge={
  async arm(){active=String(++id);epoch++;covered=true;return active;},
  async ticket(lease){return active===lease?epoch:-1;},
  async release(lease,ticket){if(active!==lease||ticket!==epoch)return false;covered=false;return true;},
  async seal(lease){if(active===lease){epoch++;covered=true;}},
 };
 return {bridge,clear:(lease:string)=>{if(active!==lease)return false;active='';covered=false;return true;},pause:()=>{epoch++;covered=true;},covered:()=>covered};
}
test('the native lease receives the snapshot token expiry in milliseconds',async()=>{
 const {bridge}=native();
 const expiry=1_800_000_000_000;
 const lease=armPrivacy({...bridge,arm:async expiresAt=>{expect(expiresAt).toBe(expiry);return '1';}},new AbortController().signal,expiry);
 expect(await lease.id).toBe('1');
});
test('a current local ticket can uncover the same lease, old epoch cannot',async()=>{
 const n=native(),owner=new AbortController(),check=new AbortController();
 const lease=armPrivacy(n.bridge,owner.signal,Date.now()+60_000),old=await privacyTicket(lease,check.signal);
 expect(n.covered()).toBe(true);
 n.pause();
 expect(await releasePrivacy(lease,old,check.signal)).toBe(false);
 expect(n.covered()).toBe(true);
 const current=await privacyTicket(lease,check.signal);
 expect(await releasePrivacy(lease,current,check.signal)).toBe(true);
 expect(n.covered()).toBe(false);
});
test('aborted checks and sessions cannot request release; old clear cannot remove new lease',async()=>{
 const n=native(),owner=new AbortController(),check=new AbortController();
 const lease=armPrivacy(n.bridge,owner.signal,Date.now()+60_000),ticket=await privacyTicket(lease,check.signal);
 check.abort();expect(await releasePrivacy(lease,ticket,check.signal)).toBe(false);
 owner.abort();expect(await releasePrivacy(lease,ticket,new AbortController().signal)).toBe(false);
 const next=armPrivacy(n.bridge,new AbortController().signal,Date.now()+60_000);
 await next.id;
 expect(n.clear(await lease.id)).toBe(false);
 expect(n.covered()).toBe(true);
});

test('native lifecycle snapshots cannot overwrite newer recreation events',async()=>{
 const n=native();
 let initial!:(state:PrivacyActivityState)=>void;
 let listener:((state:PrivacyActivityState)=>void)|undefined;
 const bridge:PrivacyActivityBridge={...n.bridge,
  activityState:()=>new Promise(resolve=>{initial=resolve;}),
  addListener(_event,fn){listener=fn;return {remove(){listener=undefined;}};}
 };
 const seen:PrivacyActivityState[]=[];
 const watch=observePrivacyActivity(bridge,state=>seen.push(state),()=>{throw Error('unexpected lifecycle error');});
 listener?.({revision:2,active:false});
 listener?.({revision:3,active:true});
 initial({revision:1,active:true});
 await Promise.resolve();
 listener?.({revision:3,active:true});
 listener?.({revision:4,active:true});
 expect(seen).toEqual([{revision:2,active:false},{revision:3,active:true},{revision:4,active:true}]);
 watch.stop();
 listener?.({revision:5,active:false});
 expect(seen).toHaveLength(3);
});
const flush=()=>new Promise<void>(resolve=>setTimeout(resolve,0));
test('coalesced Activity recreation supersedes pending local tickets without contacting GitHub',async()=>{
 const n=native(),owner=new AbortController();
 const tickets:((epoch:number)=>void)[]=[];
 let listener:((state:PrivacyActivityState)=>void)|undefined;
 const bridge:PrivacyActivityBridge={...n.bridge,
  ticket:()=>new Promise(resolve=>tickets.push(resolve)),
  activityState:async()=>({revision:1,active:true}),
  addListener(_event,fn){listener=fn;return {remove(){listener=undefined;}};}
 };
 const lease=armPrivacy(bridge,owner.signal,Date.now()+300_000);
 let closed=0;
 const stop=watchPrivacyLease(bridge,lease,()=>{closed++;});
 await flush();
 n.pause();listener?.({revision:3,active:true});
 await flush();
 expect(tickets).toHaveLength(2);
 tickets[0](1);await flush();
 expect(n.covered()).toBe(true);
 tickets[1](2);await flush();
 expect(n.covered()).toBe(false);
 expect(closed).toBe(0);
 stop();owner.abort();
});
test('an expired native lease closes on resume even when JS timers were suspended',async()=>{
 const n=native(),owner=new AbortController();
 let active=false,closed=0;
 let listener:((state:PrivacyActivityState)=>void)|undefined;
 const bridge:PrivacyActivityBridge={...n.bridge,
  release:async()=>false,
  activityState:async()=>({revision:active?2:1,active}),
  addListener(_event,fn){listener=fn;return {remove(){listener=undefined;}};}
 };
 const lease=armPrivacy(bridge,owner.signal,Date.now()-1);
 const stop=watchPrivacyLease(bridge,lease,()=>{closed++;owner.abort();});
 await flush();expect(closed).toBe(0);
 active=true;listener?.({revision:2,active:true});await flush();
 expect(closed).toBe(1);expect(n.covered()).toBe(true);
 stop();
});

test('cover cancellation aborts only its opening, even with delayed or repeated events',async()=>{
 const n=native(),owner=new AbortController();
 let emit!:(e:{id:string})=>void,removed=0,calls=0;
 const bridge={...n.bridge,addListener(_name:string,fn:typeof emit){emit=fn;return {remove(){removed++;}};}};
 const lease=armOpening({...bridge,addListener(name,fn){
  fn({id:'old'}); // A queued event delivered during subscription.
  return bridge.addListener(name,fn);
 }},owner.signal,Date.now()+60000,()=>{calls++;owner.abort();});
 emit({id:'old'});
 const id=await lease.id;
 expect(calls).toBe(0);
 const signal=new AbortController().signal,ticket=await privacyTicket(lease,signal);
 emit({id});emit({id});await Promise.resolve();
 expect(calls).toBe(1);expect(removed).toBe(1);
 expect(await releasePrivacy(lease,ticket,signal)).toBe(false);
 expect(n.covered()).toBe(true);
});

test('removed opening listeners cannot close a loaded or replaced reader',async()=>{
 for(const loaded of [true,false]){
  const n=native(),owner=new AbortController(),signal=new AbortController().signal;
  let emit!:(e:{id:string})=>void,removed=0,calls=0;
  const bridge={...n.bridge,addListener(_name:string,fn:typeof emit){emit=fn;return {remove(){removed++;}};}};
  const lease=armOpening(bridge,owner.signal,Date.now()+60000,()=>{calls++;});
  const id=await lease.id;
  if(loaded)expect(await releasePrivacy(lease,await privacyTicket(lease,signal),signal)).toBe(true);
  else owner.abort();
  emit({id});await Promise.resolve();
  expect(removed).toBe(1);expect(calls).toBe(0);
 }
});
