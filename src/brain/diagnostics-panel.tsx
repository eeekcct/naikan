import {useState} from 'react';
import {Platform,View} from 'react-native';
import Constants from 'expo-constants';
import {useLanguage} from './language';
import {useLibrary} from './session';
import {Action,Copy} from './ui';
import {isGitObjectId} from './git-object-id';
const build=process.env.EXPO_PUBLIC_NAIKAN_BUILD_SHA;
export function DiagnosticsPanel(){
 const {t}=useLanguage(),s=useLibrary(),[show,setShow]=useState(false);
 const details=s.library?.source.diagnostics?.();
 const [,rerender]=useState(0);
 return <View style={{gap:8}}><Action label={show?t('Hide diagnostics'):t('Device diagnostics')} onPress={()=>setShow(v=>!v)}/>{show?<><Copy size={13}>{t('App version: ')}{Constants.expoConfig?.version??'—'} · {Platform.OS}</Copy><Copy size={13}>{t('Build commit: ')}{isGitObjectId(build)?build.slice(0,12):'—'}</Copy><Copy size={13}>{t('Source objects: ')}{s.library?.brain?.objects.size??'—'}</Copy>{details?<Copy size={13}>{t('Snapshot request count: ')}{details.requests} / {details.requestLimit}</Copy>:null}<Action label={t('Refresh diagnostics')} onPress={()=>rerender(v=>v+1)}/><Copy muted size={12}>{t('Diagnostics contain counts, not credentials or document text.')}</Copy></>:null}</View>;
}
