const key='naikan.sources.v1';
export async function readSources(){if(typeof window==='undefined')throw Error('Storage unavailable');return window.localStorage.getItem(key);}
export async function writeSources(value:string){if(typeof window==='undefined')throw Error('Storage unavailable');window.localStorage.setItem(key,value);}
