// One live repository lease, with bounded checks and no overlapping requests.
// The transport remains separately bound to its original token expiry.
export type AuthorizationResult='valid'|'removed'|'unavailable';
export const AUTHORIZATION_INTERVAL_MS=60_000, AUTHORIZATION_TIMEOUT_MS=15_000;
export function watchAuthorization(signal:AbortSignal,verify:(signal:AbortSignal)=>Promise<AuthorizationResult>,onFailure:(result:Exclude<AuthorizationResult,'valid'>)=>void,interval=AUTHORIZATION_INTERVAL_MS,timeout=AUTHORIZATION_TIMEOUT_MS,initiallyActive=true,immediate=false){
 let active=initiallyActive,stopped=false,scheduled:ReturnType<typeof setTimeout>|undefined,deadline:ReturnType<typeof setTimeout>|undefined,inflight:AbortController|undefined;
 function clear(){if(scheduled!==undefined)clearTimeout(scheduled);scheduled=undefined;}
 function cancelCheck(){if(deadline!==undefined)clearTimeout(deadline);deadline=undefined;const previous=inflight;inflight=undefined;previous?.abort();}
 function stop(){if(stopped)return;stopped=true;clear();cancelCheck();signal.removeEventListener('abort',stop);}
 function fail(result:Exclude<AuthorizationResult,'valid'>){if(stopped||signal.aborted)return;stop();onFailure(result);}
 function schedule(){clear();if(!stopped&&!signal.aborted&&active&&!inflight)scheduled=setTimeout(check,interval);}
 function check(){
  clear();if(stopped||signal.aborted||!active||inflight)return;
  const c=new AbortController();inflight=c;
  deadline=setTimeout(()=>{if(inflight===c)fail('unavailable');},timeout);
  void Promise.resolve().then(()=>c.signal.aborted?'unavailable' as const:verify(c.signal)).then(result=>{
   if(stopped||signal.aborted||inflight!==c)return;
   if(deadline!==undefined)clearTimeout(deadline);deadline=undefined;inflight=undefined;
   if(result!=='valid'){fail(result);return;}schedule();
  },()=>{if(inflight===c)fail('unavailable');});
 }
 function setActive(value:boolean){if(stopped||active===value)return;active=value;if(active)check();else{clear();cancelCheck();}}
 if(signal.aborted)stop();else{signal.addEventListener('abort',stop,{once:true});if(immediate)check();else schedule();}
 return {setActive,stop};
}
