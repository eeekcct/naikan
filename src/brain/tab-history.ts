import {isId} from './model';
export const MAX_HISTORY=20,MAX_TABS=8;
export function validHistoryTab(tab:unknown):tab is string{
 return typeof tab==='string'&&tab.length<=200&&/^(?:home|more|extra|entry:[a-z0-9-]+|[a-z0-9-]+:(?:object|view:[a-z0-9-]+|projection:[a-z0-9-]+))$/.test(tab);
}
export function recordTabHistory(history:ReadonlyMap<string,readonly string[]>,tab:string,id:string){
 if(!validHistoryTab(tab)||!isId(id))return history;
 const next=new Map(history),prior=next.get(tab)??[];
 next.delete(tab);next.set(tab,[id,...prior.filter(x=>x!==id)].slice(0,MAX_HISTORY));
 while(next.size>MAX_TABS){const first=next.keys().next().value;if(first===undefined)break;next.delete(first);}
 return next;
}
