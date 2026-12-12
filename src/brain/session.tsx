import { createContext,useContext,useEffect,useRef,useState,type ReactNode } from 'react';
import { demoSource,engineeringSource } from './fixture';
import { openBrain,type Brain,type Source } from './model';
import { publicSource } from './public-source';
type Library={source:Source;brain:Brain|null};
type State={library?:Library;busy:boolean;error?:string;connect(name:string):void;demo():void;engineering():void;cancel():void};
const Context=createContext<State|null>(null);
export function LibraryProvider({children}:{children:ReactNode}){
 const [library,setLibrary]=useState<Library>(),[busy,setBusy]=useState(true),[error,setError]=useState<string>();const ref=useRef<AbortController|null>(null);
 async function load(make:(signal:AbortSignal)=>Promise<Source>){
  ref.current?.abort();const c=new AbortController();ref.current=c;setBusy(true);setError(undefined);setLibrary(undefined);
  try{const source=await make(c.signal),brain=await openBrain(source);if(!c.signal.aborted){if(brain)brain.onInvalid=()=>{if(!c.signal.aborted){setLibrary(undefined);setError('Index does not match canonical data. Refresh the library.');c.abort();}};setLibrary({source,brain});}}
  catch(e){if(!c.signal.aborted)setError(e instanceof Error?e.message:'Unable to open library');}
  finally{if(!c.signal.aborted)setBusy(false);}
 }
 useEffect(()=>{let live=true;const c=new AbortController();ref.current=c;Promise.resolve().then(()=>demoSource()).then(async source=>({source,brain:await openBrain(source)})).then(value=>{if(live&&!c.signal.aborted){if(value.brain)value.brain.onInvalid=()=>{if(!c.signal.aborted){setLibrary(undefined);setError('Index does not match canonical data. Refresh the library.');c.abort();}};setLibrary(value);}},()=>{if(live&&!c.signal.aborted)setError('Sample library unavailable');}).finally(()=>{if(live&&!c.signal.aborted)setBusy(false);});return()=>{live=false;ref.current?.abort();};},[]);
 return <Context.Provider value={{library,busy,error,connect:name=>{void load(s=>publicSource(name,s));},demo:()=>{void load(async()=>demoSource());},engineering:()=>{void load(async()=>engineeringSource());},cancel:()=>{ref.current?.abort();setBusy(false);setError('Connection canceled');}}}>{children}</Context.Provider>;
}
export function useLibrary(){const s=useContext(Context);if(!s)throw Error('Library provider missing');return s;}
