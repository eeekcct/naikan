import {createContext,useContext,useEffect,useRef,useState,type ReactNode} from 'react';
import {AppState,View} from 'react-native';
import {parseLanguage,resolveLanguage,translate,type Language,type LanguagePreference} from './locale-core';
import {readLanguage,writeLanguage,systemLocale} from './language-storage';
type State={language:Language;preference:LanguagePreference;ready:boolean;warning?:string;choose(p:LanguagePreference):void;t(s:string):string};
const Context=createContext<State>({language:'en',preference:'system',ready:false,choose:()=>{},t:s=>s});
export function LanguageProvider({children}:{children:ReactNode}){const [preference,setPreference]=useState<LanguagePreference>('system'),[locale,setLocale]=useState(systemLocale),[ready,setReady]=useState(false),[warning,setWarning]=useState<string>();const queue=useRef(Promise.resolve()),generation=useRef(0),live=useRef(false);
 useEffect(()=>{live.current=true;let active=true;readLanguage().then(raw=>{if(active)setPreference(parseLanguage(raw));},()=>{if(active)setWarning('Could not load language preference.');}).finally(()=>{if(active)setReady(true);});const sub=AppState.addEventListener('change',state=>{if(state==='active')setLocale(systemLocale());});return()=>{active=false;live.current=false;sub.remove();};},[]);
 const language=resolveLanguage(preference,locale);const t=(s:string)=>translate(language,s);
 function choose(p:LanguagePreference){if(!ready)return;setPreference(p);setLocale(systemLocale());const g=++generation.current;queue.current=queue.current.catch(()=>{}).then(()=>writeLanguage(p)).then(()=>{if(live.current&&generation.current===g)setWarning(undefined);},()=>{if(live.current&&generation.current===g)setWarning('Could not save language preference.');});}
 return <Context.Provider value={{language,preference,ready,warning,choose,t}}>{ready?children:<View style={{flex:1}}/>}</Context.Provider>;
}
export const useLanguage=()=>useContext(Context);
// Explicitly wrap app-owned messages; never translate Brain text, names or labels.
export function LocalText({message}:{message:string}){return <>{useLanguage().t(message)}</>;}
