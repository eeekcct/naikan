// Only the public, short-lived user code can be explicitly copied. Never
// accept a device_code, access token, refresh token or arbitrary text here.
export async function copyUserCode(code:string,write:(value:string)=>Promise<boolean>):Promise<boolean>{
 if(!/^[A-Z0-9]{4}-[A-Z0-9]{4}$/.test(code))return false;
 try{return await write(code)===true;}catch{return false;}
}
