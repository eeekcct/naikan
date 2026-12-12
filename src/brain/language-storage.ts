const key='naikan.language.v1';
export async function readLanguage(){return typeof window==='undefined'?null:window.localStorage.getItem(key);}
export async function writeLanguage(value:string){if(typeof window==='undefined')throw Error('Storage unavailable');window.localStorage.setItem(key,value);}
export function systemLocale(){return typeof navigator==='undefined'?'en':navigator.language;}
