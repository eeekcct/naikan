import {expect,test} from 'bun:test';
import {startDeviceFlow,pollDeviceFlow,refreshDeviceCredentials,VERIFY_URL,type DeviceFetch,type DeviceRequest} from '../src/brain/device-flow-core';
const id='Iv1.synthetic123',device='D'.repeat(40),access='ghu_'+'A'.repeat(36),refresh='ghr_'+'B'.repeat(36);
const issued={device_code:device,user_code:'ABCD-EFGH',verification_uri:VERIFY_URL,expires_in:900,interval:5};
const tokens={access_token:access,refresh_token:refresh,expires_in:28800,refresh_token_expires_in:15897600,scope:'',token_type:'bearer'};
function transport(responses:unknown[],over?:{url?:string;redirected?:boolean}){
 const calls:{url:string;request:DeviceRequest}[]=[];
 const fetch:DeviceFetch=async(url,request)=>{calls.push({url,request});if(!responses.length)throw Error('unexpected request');const r=new Response(JSON.stringify(responses.shift()));return {ok:r.ok,status:r.status,headers:r.headers,body:r.body,url:over?.url??url,redirected:over?.redirected??false};};
 return {fetch,calls};
}
function clock(){let t=1000;const delays:number[]=[];return {now:()=>t,sleep:async(ms:number)=>{delays.push(ms);t+=ms;},delays};}
test('device grant uses fixed endpoints and honors pending and slow_down',async()=>{
 const m=transport([issued,{error:'authorization_pending'},{error:'slow_down'},tokens]),c=clock(),signal=new AbortController().signal;
 const code=await startDeviceFlow(m.fetch,id,signal,c.now);expect(code.verificationUri).toBe(VERIFY_URL);expect(code.userCode).toBe('ABCD-EFGH');
 const result=await pollDeviceFlow(m.fetch,id,code,signal,c);expect(result.accessToken).toBe(access);expect(result.refreshExpiresAt).toBe(c.now()+15897600000);expect(c.delays).toEqual([5000,5000,10000]);
 expect(m.calls[0].url).toBe('https://github.com/login/device/code');expect(m.calls[0].request.body).toContain('scope=offline_access');
 for(const call of m.calls.slice(1)){expect(call.url).toBe('https://github.com/login/oauth/access_token');expect(call.request.body).toContain('device_code='+device);expect(call.request.body).toContain('grant_type=urn%3Aietf%3Aparams%3Aoauth%3Agrant-type%3Adevice_code');}
 for(const {request} of m.calls){expect(request.redirect).toBe('error');expect(request.credentials).toBe('omit');expect(request.body).not.toContain('client_secret');}
});
test('denial, expiration and cancellation stop polling',async()=>{
 const c=clock(),m=transport([issued,{error:'access_denied'}]),ac=new AbortController(),code=await startDeviceFlow(m.fetch,id,ac.signal,c.now);
 await expect(pollDeviceFlow(m.fetch,id,code,ac.signal,c)).rejects.toThrow('denied');expect(m.calls.length).toBe(2);
 await expect(pollDeviceFlow(m.fetch,id,{...code,expiresAt:c.now()+5000},ac.signal,c)).rejects.toThrow('expired');expect(m.calls.length).toBe(2);
 ac.abort();await expect(pollDeviceFlow(m.fetch,id,code,ac.signal,c)).rejects.toThrow('canceled');
});
test('reject foreign verification URLs, redirects and non-app tokens',async()=>{
 const signal=new AbortController().signal;
 for(const value of [{...issued,verification_uri:'https://example.invalid/'},{...issued,interval:0},{...issued,device_code:''}])await expect(startDeviceFlow(transport([value]).fetch,id,signal)).rejects.toThrow();
 await expect(startDeviceFlow(transport([issued],{redirected:true}).fetch,id,signal)).rejects.toThrow('request failed');
 const c=clock(),m=transport([issued,{...tokens,access_token:'github_pat_'+'X'.repeat(40)}]),code=await startDeviceFlow(m.fetch,id,signal,c.now);
 await expect(pollDeviceFlow(m.fetch,id,code,signal,c)).rejects.toThrow('Invalid GitHub App');
});
test('refresh rotates both tokens without a client secret',async()=>{
 const c=clock(),signal=new AbortController().signal,previous={accessToken:access,refreshToken:refresh,expiresAt:1000,refreshExpiresAt:1000000};
 const next={...tokens,access_token:'ghu_'+'C'.repeat(36),refresh_token:'ghr_'+'D'.repeat(36)},m=transport([next]);
 expect((await refreshDeviceCredentials(m.fetch,id,previous,signal,c.now)).refreshToken).toBe(next.refresh_token);
 expect(m.calls[0].request.body).toContain('grant_type=refresh_token');expect(m.calls[0].request.body).toContain('refresh_token='+refresh);expect(m.calls[0].request.body).not.toContain('client_secret');
 await expect(refreshDeviceCredentials(m.fetch,id,{...previous,refreshExpiresAt:1000},signal,c.now)).rejects.toThrow('expired');
 await expect(refreshDeviceCredentials(transport([tokens]).fetch,id,previous,signal,c.now)).rejects.toThrow('rotation failed');
});

test('slow_down honors an increased server interval',async()=>{const m=transport([issued,{error:'slow_down',interval:20},tokens]),c=clock(),signal=new AbortController().signal;const code=await startDeviceFlow(m.fetch,id,signal,c.now);await pollDeviceFlow(m.fetch,id,code,signal,c);expect(c.delays).toEqual([5000,20000]);});
