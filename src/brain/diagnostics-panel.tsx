import {useState} from 'react';
import {Platform,View} from 'react-native';
import Constants from 'expo-constants';
import {useLanguage} from './language';
import {useLibrary} from './session';
import {offlineStore,offlineAvailable} from './offline-store';
import {Action,Copy} from './ui';
import type {OfflineUsage} from './offline-slot-store';
import {isGitObjectId} from './git-object-id';
const build=process.env.EXPO_PUBLIC_NAIKAN_BUILD_SHA;
export function DiagnosticsPanel(){
 const {t}=useLanguage(),s=useLibrary(),[show,setShow]=useState(false),[usage,setUsage]=useState<OfflineUsage[]>(),[failed,setFailed]=useState(false);
 const details=s.library?.source.diagnostics?.();
 function refresh(){setFailed(false);setUsage(undefined);if(offlineAvailable)void offlineStore.usage().then(setUsage,()=>setFailed(true));}
 return <View style={{gap:8}}><Action label={show?t('Hide diagnostics'):t('Device diagnostics')} onPress={()=>{if(!show)refresh();setShow(v=>!v);}}/>{show?<><Copy size={13}>{t('App version: ')}{Constants.expoConfig?.version??'—'} · {Platform.OS}</Copy><Copy size={13}>{t('Build commit: ')}{isGitObjectId(build)?build.slice(0,12):'—'}</Copy><Copy size={13}>{t('Source objects: ')}{s.library?.brain?.objects.size??'—'}</Copy>{details?<Copy size={13}>{t('Snapshot request count: ')}{details.requests} / {details.requestLimit}</Copy>:null}{offlineAvailable?<><Copy size={13}>{t('Offline storage usage')}</Copy>{failed?<Copy muted>{t('Storage usage unavailable.')}</Copy>:usage?usage.length?usage.map((p,i)=><Copy key={p.identity} size={12}>{s.registry.repositories.find(r=>r.identity===p.identity)?.name??(t('Saved copy ')+(i+1))}: {p.bytes===null?t('Unavailable'):(p.bytes/1048576).toFixed(2)+' MiB'}</Copy>):<Copy muted>{t('No saved offline copies.')}</Copy>:<Copy muted>{t('Loading…')}</Copy>}</>:null}<Action label={t('Refresh diagnostics')} onPress={refresh}/><Copy muted size={12}>{t('Diagnostics contain counts, not credentials or document text.')}</Copy></>:null}</View>;
}
