import {createContext,useContext,useState,type ReactNode} from 'react';
import {router} from 'expo-router';
import {canonical,type Brain} from './model';
import {useLibrary} from './session';
import {recordTabHistory,validHistoryTab} from './tab-history';
type History=ReadonlyMap<string,readonly string[]>;
const EMPTY:History=new Map();
const Context=createContext<{history:History;record(tab:string,id:string):void;clear(tab:string):void}|null>(null);
export const WorkspaceOpenObject=createContext<((id:string)=>void)|undefined>(undefined);
export const HistoryOrigin=createContext<string|undefined>(undefined);
export function TabHistoryProvider({children}:{children:ReactNode}){
 const brain=useLibrary().library?.brain;
 const [state,setState]=useState<{brain:Brain;history:History}|null>(null);
 const history=brain&&state?.brain===brain?state.history:EMPTY;
 if(state&&state.brain!==brain)setState(null);
 return <Context.Provider value={{history,record(tab,id){if(!brain||brain.invalid||!canonical(brain,id))return;setState(v=>({brain,history:recordTabHistory(v?.brain===brain?v.history:EMPTY,tab,id)}));},clear(tab){if(!brain)return;setState(v=>{if(v?.brain!==brain)return v;const next=new Map(v.history);next.delete(tab);return {brain,history:next};});}}}>{children}</Context.Provider>;
}
export function useTabHistory(tab:string){const ctx=useContext(Context);return {ids:ctx?.history.get(tab)??[],clear:()=>ctx?.clear(tab)};}
export function useOpenObject(){
 const origin=useContext(HistoryOrigin),ctx=useContext(Context),workspace=useContext(WorkspaceOpenObject);
 return (id:string)=>{if(workspace){if(validHistoryTab(origin))ctx?.record(origin,id);workspace(id);return;}if(validHistoryTab(origin)){ctx?.record(origin,id);router.push({pathname:'/object/[id]',params:{id,originTab:origin}});}else router.push({pathname:'/object/[id]',params:{id}});};
}
