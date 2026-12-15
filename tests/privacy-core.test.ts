import {watchAuthorization} from '../src/brain/authorization-monitor';
import {test,expect} from 'bun:test';
import {armPrivacy,privacyTicket,releasePrivacy,observePrivacyActivity,type PrivacyActivityBridge,type PrivacyActivityState,type PrivacyBridge} from '../src/brain/privacy-core';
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
test('fresh authorization can uncover the same lease, old epoch cannot',async()=>{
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
test('coalesced Activity recreation cancels pending authorization and starts a new check',async()=>{
 const n=native(),owner=new AbortController(),requests:{signal:AbortSignal;finish:(value:'valid'|'removed')=>void}[]=[];
 let listener:((state:PrivacyActivityState)=>void)|undefined;
 const bridge:PrivacyActivityBridge={...n.bridge,
  activityState:async()=>({revision:1,active:true}),
  addListener(_event,fn){listener=fn;return {remove(){listener=undefined;}};}
 };
 const failures:string[]=[];
 const monitor=watchAuthorization(owner.signal,signal=>new Promise(resolve=>requests.push({signal,finish:resolve})),result=>failures.push(result),1000,100,false);
 const watch=observePrivacyActivity(bridge,state=>{monitor.setActive(false);monitor.setActive(state.active);},()=>{throw Error('unexpected lifecycle error');});
 await Promise.resolve();await Promise.resolve();
 expect(requests).toHaveLength(1);
 listener?.({revision:3,active:true});
 await Promise.resolve();
 expect(requests[0].signal.aborted).toBe(true);
 expect(requests).toHaveLength(2);
 requests[0].finish('removed');
 await Promise.resolve();await Promise.resolve();
 expect(failures).toEqual([]);
 requests[1].finish('valid');
 await Promise.resolve();await Promise.resolve();
 watch.stop();monitor.stop();
});
