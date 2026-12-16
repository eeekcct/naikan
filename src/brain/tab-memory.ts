import {createContext,useContext,useLayoutEffect,useState} from 'react';

// Owned by one mounted Brain. Store view settings only, never rows or mounted screens.
export type ViewMemory=Map<string,unknown>;
export const TabMemory=createContext<ViewMemory|undefined>(undefined);
export function useTabState<T>(key:string,initial:T) {
 const memory=useContext(TabMemory);
 const [value,set]=useState<T>(()=>memory?.has(key)?memory.get(key) as T:initial);
 useLayoutEffect(()=>{memory?.set(key,value);},[key,memory,value]);
 return [value,set] as const;
}
