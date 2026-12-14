const key='naikan.sources.v1';
export async function readSources(){
 const raw=window.localStorage.getItem(key);
 if(!raw||raw==='sample'||raw==='engineering')return raw;
 return JSON.parse(raw)?.selected?.kind==='engineering'?'engineering':'sample';
}
export async function writeSources(value:string){window.localStorage.setItem(key,value);}
export async function hasLegacyCopies(){return false;}
export async function deleteLegacyCopies(){}
