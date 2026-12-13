import {test,expect} from 'bun:test';
import {armPrivacy,privacyTicket,releasePrivacy,type PrivacyBridge} from '../src/brain/privacy-core';
function native(){
 let id=0,epoch=0,active='',covered=false;
 const bridge:PrivacyBridge={
  async arm(){active=String(++id);epoch++;covered=true;return active;},
  async ticket(lease){return active===lease?epoch:-1;},
  async release(lease,ticket){if(active!==lease||ticket!==epoch)return false;covered=false;return true;},
  async seal(lease){if(active===lease){epoch++;covered=true;}},
  async clear(lease){if(active!==lease)return false;active='';covered=false;return true;},
 };
 return {bridge,pause:()=>{epoch++;covered=true;},covered:()=>covered};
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
 expect(await n.bridge.clear(await lease.id)).toBe(false);
 expect(n.covered()).toBe(true);
});
