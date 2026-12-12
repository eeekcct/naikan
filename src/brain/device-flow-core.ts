// GitHub App device authorization; no client secret or PAT.
import {decodeUtf8} from '../core/config-input';
import {dict} from './model';
export const VERIFY_URL='https://github.com/login/device';
const CODE_URL='https://github.com/login/device/code',TOKEN_URL='https://github.com/login/oauth/access_token';
export type DeviceRequest={method:'POST';headers:Record<string,string>;body:string;credentials:'omit';redirect:'error';signal:AbortSignal};
export type DeviceFetch=(url:string,options:DeviceRequest)=>Promise<Pick<Response,'ok'|'status'|'redirected'|'url'|'headers'|'body'>>;
export type DeviceCode={deviceCode:string;userCode:string;verificationUri:typeof VERIFY_URL;expiresAt:number;interval:number};
export type Credentials={accessToken:string;refreshToken:string;expiresAt:number;refreshExpiresAt:number};
export function appAccessToken(value:unknown):string{
 if(typeof value!=='string'||!/^ghu_[A-Za-z0-9_]{20,}$/.test(value)||value.length>512||value.trim()!==value)throw Error('Invalid GitHub App user access token');
 return value;
}
function refreshToken(value:unknown):string{
 if(typeof value!=='string'||!/^ghr_[A-Za-z0-9_]{20,}$/.test(value)||value.length>512||value.trim()!==value)throw Error('Invalid GitHub App refresh token');
 return value;
}
function client(value:string){if(!/^[A-Za-z0-9_.-]{8,100}$/.test(value)||value.trim()!==value)throw Error('Invalid GitHub App Client ID');return value;}
function seconds(value:unknown,max:number){if(typeof value!=='number'||!Number.isSafeInteger(value)||value<1||value>max)throw Error('Invalid GitHub authorization timing');return value;}
function check(signal:AbortSignal){if(signal.aborted)throw Error('GitHub authorization canceled');}
async function post(fetch:DeviceFetch,url:string,fields:Record<string,string>,signal:AbortSignal){
 check(signal);const controller=new AbortController(),abort=()=>controller.abort();signal.addEventListener('abort',abort,{once:true});if(signal.aborted)abort();const timer=setTimeout(abort,15000);
 try{
  const body=Object.entries(fields).map(([k,v])=>encodeURIComponent(k)+'='+encodeURIComponent(v)).join('&');
  const r=await fetch(url,{method:'POST',headers:{Accept:'application/json','Content-Type':'application/x-www-form-urlencoded','Cache-Control':'no-store'},body,credentials:'omit',redirect:'error',signal:controller.signal});
  if(!r.ok||r.redirected||r.url!==url||!r.body)throw Error('Unexpected GitHub authorization response');
  const reader=r.body.getReader(),chunks:Uint8Array[]=[];let size=0;
  try{while(true){const {done,value}=await reader.read();if(done)break;if(value){size+=value.byteLength;if(size>16384)throw Error('Response too large');chunks.push(value);}}}finally{try{await reader.cancel();}catch{/* closed */}}
  check(signal);if(controller.signal.aborted)throw Error('Request timed out');
  const bytes=new Uint8Array(size);let at=0;for(const chunk of chunks){bytes.set(chunk,at);at+=chunk.length;}
  const text=decodeUtf8(bytes);if(text===undefined)throw Error('Invalid response');return dict(JSON.parse(text));
 }catch{check(signal);throw Error('GitHub authorization request failed');}
 finally{clearTimeout(timer);signal.removeEventListener('abort',abort);controller.abort();}
}
function credentials(d:Record<string,unknown>,now:number):Credentials{
 if(d.token_type!=='bearer'||d.scope!=='')throw Error('Unexpected GitHub token response');
 return {accessToken:appAccessToken(d.access_token),refreshToken:refreshToken(d.refresh_token),expiresAt:now+seconds(d.expires_in,28800)*1000,refreshExpiresAt:now+seconds(d.refresh_token_expires_in,15897600)*1000};
}
export async function startDeviceFlow(fetch:DeviceFetch,clientId:string,signal:AbortSignal,now=Date.now):Promise<DeviceCode>{
 const d=await post(fetch,CODE_URL,{client_id:client(clientId),scope:'offline_access'},signal);
 if(d.verification_uri!==VERIFY_URL||typeof d.device_code!=='string'||!/^[A-Za-z0-9_-]{16,256}$/.test(d.device_code)||typeof d.user_code!=='string'||!/^[A-Z0-9]{4}-[A-Z0-9]{4}$/.test(d.user_code))throw Error('Invalid GitHub device authorization response');
 return {deviceCode:d.device_code,userCode:d.user_code,verificationUri:VERIFY_URL,expiresAt:now()+seconds(d.expires_in,900)*1000,interval:Math.max(5,seconds(d.interval,900))};
}
export function wait(ms:number,signal:AbortSignal):Promise<void>{
 return new Promise((resolve,reject)=>{if(signal.aborted){reject(Error('GitHub authorization canceled'));return;}const abort=()=>{clearTimeout(timer);reject(Error('GitHub authorization canceled'));};const timer=setTimeout(()=>{signal.removeEventListener('abort',abort);resolve();},ms);signal.addEventListener('abort',abort,{once:true});});
}
export async function pollDeviceFlow(fetch:DeviceFetch,clientId:string,code:DeviceCode,signal:AbortSignal,clock={now:Date.now,sleep:wait}):Promise<Credentials>{
 const id=client(clientId);let interval=Math.max(5,seconds(code.interval,900))*1000;
 if(!/^[A-Za-z0-9_-]{16,256}$/.test(code.deviceCode)||!Number.isFinite(code.expiresAt)||code.expiresAt>clock.now()+900000)throw Error('Invalid device authorization');
 while(clock.now()+interval<code.expiresAt){
  check(signal);await clock.sleep(interval,signal);check(signal);if(clock.now()>=code.expiresAt)break;
  const d=await post(fetch,TOKEN_URL,{client_id:id,device_code:code.deviceCode,grant_type:'urn:ietf:params:oauth:grant-type:device_code'},signal);
  if(clock.now()>=code.expiresAt)break;
  if(d.error==='authorization_pending')continue;
  if(d.error==='slow_down'){interval=Math.max(interval+5000,typeof d.interval==='number'?seconds(d.interval,900)*1000:0);continue;}
  if(d.error==='access_denied')throw Error('GitHub authorization denied');
  if(d.error==='expired_token')break;
  if(d.error!==undefined)throw Error('GitHub authorization failed; start again');
  return credentials(d,clock.now());
 }
 throw Error('GitHub device code expired; start again');
}
export async function refreshDeviceCredentials(fetch:DeviceFetch,clientId:string,previous:Credentials,signal:AbortSignal,now=Date.now):Promise<Credentials>{
 check(signal);if(previous.refreshExpiresAt<=now())throw Error('GitHub login expired; authorize again');
 const d=await post(fetch,TOKEN_URL,{client_id:client(clientId),grant_type:'refresh_token',refresh_token:refreshToken(previous.refreshToken)},signal);
 if(d.error!==undefined)throw Error('GitHub token refresh failed; authorize again');
 const next=credentials(d,now());if(next.refreshToken===previous.refreshToken||next.accessToken===previous.accessToken)throw Error('GitHub token rotation failed; authorize again');return next;
}
