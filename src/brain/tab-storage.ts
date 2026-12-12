export async function readTabs(key:string):Promise<string|null>{return typeof window==='undefined'?null:window.localStorage.getItem('naikan.tabs.'+key);}
export async function writeTabs(key:string,value:string):Promise<void>{if(typeof window==='undefined')throw Error('Storage unavailable');window.localStorage.setItem('naikan.tabs.'+key,value);}
