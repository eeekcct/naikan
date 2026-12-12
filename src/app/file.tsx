import {useLanguage} from '../brain/language';
import { useEffect,useState } from 'react';
import { useLocalSearchParams } from 'expo-router';
import { useLibrary } from '../brain/session';
import { safePath } from '../brain/model';
import { Copy,Document,Heading,Screen } from '../brain/ui';
export default function FileScreen(){const {t}=useLanguage();const {path}=useLocalSearchParams<{path:string}>(),source=useLibrary().library?.source,[state,setState]=useState<{path:string;key?:string;text?:string;error?:string}>({path:''});const selected=typeof path==='string'&&safePath(path)&&source?path:'';
 useEffect(()=>{let live=true;if(source&&selected&&/\.(md|markdown|txt|csv|json|yaml|yml|log)$/i.test(selected)){source.read(selected).then(text=>{if(live)setState({path:selected,key:source.key,text});},()=>{if(live)setState({path:selected,key:source.key,error:'File unavailable or exceeds limits'});});}return()=>{live=false;};},[source,selected]);
 return <Screen><Heading>{selected||t("Unavailable file")}</Heading>{!selected||!/\.(md|markdown|txt|csv|json|yaml|yml|log)$/i.test(selected)?<Copy muted>{t("Unsupported or unavailable file. No external content is executed.")}</Copy>:state.path!==selected||state.key!==source?.key?<Copy muted>{t("Loading…")}</Copy>:state.error?<Copy muted>{t(state.error)}</Copy>:<Document text={state.text??''} markdown={/\.(md|markdown)$/i.test(selected)}/>}</Screen>;}
