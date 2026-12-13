// Only the displayed, short-lived user code can be explicitly copied. Never
// accept a device_code, access token, refresh token or arbitrary text here.
export const validUserCode=(code:unknown):code is string=>typeof code==='string'&&code.length===9&&/^[A-Z0-9]{4}-[A-Z0-9]{4}$/.test(code);
export async function copyUserCode(code:string,write:(value:string)=>Promise<boolean>):Promise<boolean>{
 if(!validUserCode(code))return false;
 try{return await write(code)===true;}catch{return false;}
}
