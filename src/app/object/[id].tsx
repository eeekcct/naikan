import {useLanguage} from '../../brain/language';
import { useLocalSearchParams } from 'expo-router';
import { useLibrary } from '../../brain/session';
import { canonical } from '../../brain/model';
import { Copy,ObjectDetail,Screen,ViewBoundary } from '../../brain/ui';
export default function Detail(){const {t}=useLanguage();const {id}=useLocalSearchParams<{id:string}>(),b=useLibrary().library?.brain,o=b&&typeof id==='string'?canonical(b,id):undefined;return <Screen>{b&&o?<ViewBoundary key={b.source.key+':'+o.id}><ObjectDetail b={b} o={o}/></ViewBoundary>:<Copy muted>{t("Object unavailable.")}</Copy>}</Screen>;}
