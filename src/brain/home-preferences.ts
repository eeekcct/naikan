export const HOME_SECTIONS=['stats','recent','collections'] as const;
export type HomeSection=typeof HOME_SECTIONS[number];
export const defaultHome=():HomeSection[]=>[...HOME_SECTIONS];
export function decodeHome(raw:string|null):HomeSection[]|null{
 if(raw===null||raw.length>128)return null;
 try{const v:unknown=JSON.parse(raw);if(!Array.isArray(v)||v.length>HOME_SECTIONS.length||!v.every(x=>HOME_SECTIONS.includes(x))||new Set(v).size!==v.length)return null;return v;}catch{return null;}
}
export function moveHome(items:HomeSection[],index:number,delta:-1|1){
 const next=[...items],to=index+delta;
 if(!Number.isInteger(index)||index<0||index>=next.length||to<0||to>=next.length)return next;
 [next[index],next[to]]=[next[to],next[index]];return next;
}
