import {createContext,useContext,useState,type ReactNode} from 'react';
import {router,useLocalSearchParams} from 'expo-router';
import {canonical,type Brain} from './model';
import {useLibrary} from './session';
import {recordTabHistory,validHistoryTab} from './tab-history';
type History=ReadonlyMap<string,readonly string[]>;
const EMPTY:History=new Map();
type Shelf = {brain: Brain; select: () => void};
const RegisterShelf = createContext<((shelf?: Shelf) => void) | null>(null);
const ShelfContext = createContext<Shelf | undefined>(undefined);

export function useShelfRegistration(){return useContext(RegisterShelf);}
export function useOpenShelf() {
 const shelf=useContext(ShelfContext);
 const {fromShelf}=useLocalSearchParams<{fromShelf?:string}>();
 // Prefer the actual list, including its query, filters, page and scroll position.
 if(fromShelf==='1' && router.canGoBack())return ()=>router.back();
 if(!shelf)return undefined;
 return ()=>{
  shelf.select();
  if(router.canGoBack())router.dismissTo('/');
 };
}

const Context=createContext<{history:History;record(tab:string,id:string):void;clear(tab:string):void}|null>(null);
export const WorkspaceOpenObject=createContext<((id:string,fromShelf?:string)=>void)|undefined>(undefined);
export const HistoryOrigin=createContext<string|undefined>(undefined);
export function TabHistoryProvider({children}:{children:ReactNode}){
 const brain=useLibrary().library?.brain;
 const [shelf,setShelf]=useState<Shelf>();
 const [state,setState]=useState<{brain:Brain;history:History}|null>(null);
 const history=brain&&state?.brain===brain?state.history:EMPTY;
 if(state&&state.brain!==brain)setState(null);
 return <RegisterShelf.Provider value={setShelf}><ShelfContext.Provider value={shelf?.brain===brain?shelf:undefined}><Context.Provider value={{history,record(tab,id){if(!brain||brain.invalid||!canonical(brain,id))return;setState(v=>({brain,history:recordTabHistory(v?.brain===brain?v.history:EMPTY,tab,id)}));},clear(tab){if(!brain)return;setState(v=>{if(v?.brain!==brain)return v;const next=new Map(v.history);next.delete(tab);return {brain,history:next};});}}}>{children}</Context.Provider></ShelfContext.Provider></RegisterShelf.Provider>;
}
export function useTabHistory(tab:string){const ctx=useContext(Context);return {ids:ctx?.history.get(tab)??[],clear:()=>ctx?.clear(tab)};}
export function useOpenObject(source?:'shelf'){
 const origin=useContext(HistoryOrigin),ctx=useContext(Context),workspace=useContext(WorkspaceOpenObject);
 return (id:string)=>{
  const fromShelf=source==='shelf'?'1':undefined;
  const originTab=validHistoryTab(origin)?origin:undefined;
  if(originTab)ctx?.record(originTab,id);
  if(workspace){workspace(id,fromShelf);return;}
  router.push({pathname:'/object/[id]',params:{id,...(originTab?{originTab}:{}),...(fromShelf?{fromShelf}:{})}});
 };
}
