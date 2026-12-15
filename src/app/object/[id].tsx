import {HistoryOrigin} from '../../brain/tab-history-context';
import {validHistoryTab} from '../../brain/tab-history';
import {useLanguage} from '../../brain/language';
import { useLocalSearchParams } from 'expo-router';
import { useLibrary } from '../../brain/session';
import { canonical } from '../../brain/model';
import { Copy,ObjectDetail,ObjectScreen,ViewBoundary } from '../../brain/ui';
export default function Detail(){const {t}=useLanguage();const {id,originTab}=useLocalSearchParams<{id:string;originTab?:string}>(),b=useLibrary().library?.brain,o=b&&typeof id==='string'?canonical(b,id):undefined;return <HistoryOrigin.Provider value={validHistoryTab(originTab)?originTab:undefined}><ObjectScreen>{b&&o?<ViewBoundary key={b.source.key+':'+o.id}><ObjectDetail b={b} o={o}/></ViewBoundary>:<Copy muted>{t("Object unavailable.")}</Copy>}</ObjectScreen></HistoryOrigin.Provider>;}
