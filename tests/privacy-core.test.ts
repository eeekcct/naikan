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
test('fresh authorization can uncover the same lease, old epoch cannot',async()=>{
 const n=native(),owner=new AbortController(),check=new AbortController();
 const lease=armPrivacy(n.bridge,owner.signal),old=await privacyTicket(lease,check.signal);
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
 const lease=armPrivacy(n.bridge,owner.signal),ticket=await privacyTicket(lease,check.signal);
 check.abort();expect(await releasePrivacy(lease,ticket,check.signal)).toBe(false);
 owner.abort();expect(await releasePrivacy(lease,ticket,new AbortController().signal)).toBe(false);
 const next=armPrivacy(n.bridge,new AbortController().signal);
 await next.id;
 expect(n.clear(await lease.id)).toBe(false);
 expect(n.covered()).toBe(true);
});

function interactivity(){
 const n=native();
 let initial!:(state:PrivacyActivityState)=>void;
 let listener:((state:PrivacyActivityState)=>void)|undefined;
 const bridge:PrivacyActivityBridge={...n.bridge,
  activityState:()=>new Promise(resolve=>{initial=resolve;}),
  addListener(_event,fn){listener=fn;return {remove(){listener=undefined;}};}
 };
 return {bridge,initial:(state:PrivacyActivityState)=>initial(state),emit:(state:PrivacyActivityState)=>listener?.(state)};
}
test('native focus revision wins over a stale initial snapshot; repeated active revisions are not collapsed',async()=>{
 const n=interactivity(),observed:PrivacyActivityState[]=[];
 const watch=observePrivacyActivity(n.bridge,state=>observed.push(state),()=>{throw Error('unexpected');});
 n.emit({revision:2,active:false});
 n.emit({revision:3,active:true});
 n.initial({revision:1,active:true});
 await Promise.resolve();
 n.emit({revision:3,active:true});
 n.emit({revision:4,active:true});
 n.emit({revision:2,active:false});
 expect(observed).toEqual([{revision:2,active:false},{revision:3,active:true},{revision:4,active:true}]);
 watch.stop();
 n.emit({revision:5,active:false});
 expect(observed).toHaveLength(3);
});
test('native focus events cancel checks and trigger a fresh verification even without AppState change',async()=>{
 const n=interactivity(),owner=new AbortController(),requests:{signal:AbortSignal;finish:(value:'valid'|'removed')=>void}[]=[];
 const failures:string[]=[];
 const monitor=watchAuthorization(owner.signal,signal=>new Promise(resolve=>requests.push({signal,finish:resolve})),result=>failures.push(result),1000,100,false);
 const watch=observePrivacyActivity(n.bridge,state=>{monitor.setActive(false);monitor.setActive(state.active);},()=>{throw Error('unexpected');});
 n.initial({revision:1,active:true});
 await Promise.resolve();await Promise.resolve();
 expect(requests).toHaveLength(1);
 n.emit({revision:2,active:false});expect(requests[0].signal.aborted).toBe(true);
 n.emit({revision:3,active:true});await Promise.resolve();
 expect(requests).toHaveLength(2);
 n.emit({revision:4,active:true});await Promise.resolve();
 expect(requests[1].signal.aborted).toBe(true);expect(requests).toHaveLength(3);
 requests[0].finish('removed');requests[1].finish('removed');
 await Promise.resolve();await Promise.resolve();
 expect(failures).toEqual([]);
 requests[2].finish('valid');
 await Promise.resolve();await Promise.resolve();
 watch.stop();monitor.stop();
});
