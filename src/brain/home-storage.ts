export async function readHome(key:string):Promise<string|null>{return typeof window==='undefined'?null:window.localStorage.getItem('naikan.home.'+key);}
export async function writeHome(key:string,value:string):Promise<void>{if(typeof window==='undefined')throw Error('Storage unavailable');window.localStorage.setItem('naikan.home.'+key,value);}
