export async function readPosition(key:string){if(typeof window==='undefined')throw Error('Storage unavailable');return window.localStorage.getItem(key);}
export async function writePosition(key:string,value:string){if(typeof window==='undefined')throw Error('Storage unavailable');window.localStorage.setItem(key,value);}
export async function removePosition(key:string){if(typeof window==='undefined')throw Error('Storage unavailable');window.localStorage.removeItem(key);}
