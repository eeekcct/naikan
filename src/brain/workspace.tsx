import {createContext,useContext,useEffect,useState,type ReactNode} from 'react';
import {Tabs,Stack,router} from 'expo-router';
import {useLibrary} from './session';
import {defaultTabs,readPins,resolveTab,scope,tabId,type Tab} from './tabs';
import {readTabs} from './tab-storage';
import {defaultHome,decodeHome,type HomeSection} from './home-preferences';
import {readHome} from './home-storage';
import {useLanguage} from './language';
import {Action,Copy,Heading,ObjectDetail,ObjectScreen,Screen,ViewBoundary,ViewPanel,useColors} from './ui';
import {canonical,type Brain} from './model';
import {Home} from './navigation';
import {HistoryOrigin,WorkspaceOpenObject} from './tab-history-context';
export type WorkspaceSlot='home'|'one'|'two'|'three'|'more';
type Config={brain:Brain;tabs:Tab[];home:HomeSection[]};
const Context=createContext<Config|null>(null);
export const workspaceEnabled=process.env.EXPO_PUBLIC_NAIKAN_TAB_STACKS==='1';
function openDetail(slot:WorkspaceSlot,id:string,fromShelf?:string){
 const params=fromShelf?{id,fromShelf}:{id};
 switch(slot){
  case 'home':router.push({pathname:'/workspace/home/object/[id]',params});break;
  case 'one':router.push({pathname:'/workspace/one/object/[id]',params});break;
  case 'two':router.push({pathname:'/workspace/two/object/[id]',params});break;
  case 'three':router.push({pathname:'/workspace/three/object/[id]',params});break;
 }
}
export function WorkspaceLayout(){
 const b=useLibrary().library?.brain;
 if(!workspaceEnabled||!b||b.invalid||b.source.sessionOnly)return <Screen><Copy muted>Independent tab preview unavailable.</Copy><Action label="Return" onPress={()=>router.dismissTo('/')}/></Screen>;
 return <WorkspaceTabs key={scope(b)+':'+b.source.key} b={b}/>;
}
function WorkspaceTabs({b}:{b:Brain}){
 const {t}=useLanguage(),c=useColors(),[cfg,setCfg]=useState<Config>();
 useEffect(()=>{let live=true;void Promise.all([readTabs(scope(b)).catch(()=>null),readHome(scope(b)).catch(()=>null)]).then(([tabs,home])=>{if(live)setCfg({brain:b,tabs:readPins(b,tabs)??defaultTabs(b),home:decodeHome(home)??defaultHome()});});return()=>{live=false;};},[b]);
 if(!cfg||cfg.brain!==b)return <Screen><Copy muted>{t('Loading…')}</Copy></Screen>;
 return <Context.Provider value={cfg}><Tabs screenOptions={{headerShown:false,tabBarActiveTintColor:c.fg,tabBarInactiveTintColor:c.muted,tabBarStyle:{backgroundColor:c.bg,borderTopColor:c.line}}}><Tabs.Screen name="home" options={{title:t('Home')}}/><Tabs.Screen name="one" options={{title:cfg.tabs[0]?.label??'',href:cfg.tabs[0]?'/workspace/one':null}}/><Tabs.Screen name="two" options={{title:cfg.tabs[1]?.label??'',href:cfg.tabs[1]?'/workspace/two':null}}/><Tabs.Screen name="three" options={{title:cfg.tabs[2]?.label??'',href:cfg.tabs[2]?'/workspace/three':null}}/><Tabs.Screen name="more" options={{title:t('More')}}/></Tabs></Context.Provider>;
}
export function WorkspaceStack(){
 const c=useColors();return <Stack screenOptions={{headerStyle:{backgroundColor:c.bg},headerTintColor:c.fg,contentStyle:{backgroundColor:c.bg}}}><Stack.Screen name="index" options={{headerShown:false}}/><Stack.Screen name="object/[id]" options={{title:''}}/></Stack>;
}
function Origin({slot,children}:{slot:WorkspaceSlot;children:ReactNode}){
 const cfg=useContext(Context),index=slot==='one'?0:slot==='two'?1:slot==='three'?2:-1,tab=index>=0?cfg?.tabs[index]:undefined;
 return <HistoryOrigin.Provider value={tab?tabId(tab):slot}><WorkspaceOpenObject.Provider value={(id,fromShelf)=>openDetail(slot,id,fromShelf)}>{children}</WorkspaceOpenObject.Provider></HistoryOrigin.Provider>;
}
export function WorkspaceRoot({slot}:{slot:WorkspaceSlot}){
 const cfg=useContext(Context),{t}=useLanguage();if(!cfg)return null;const {brain:b}=cfg;
 if(slot==='more')return <Screen><Heading>{t('Independent tab preview')}</Heading><Copy muted>{t('Tab stacks remain separate in this preview. Edit connections and tab settings in the regular navigation.')}</Copy><Action label={t('Return to regular navigation')} onPress={()=>router.dismissTo('/')}/></Screen>;
 const tab=cfg.tabs[slot==='one'?0:slot==='two'?1:2],target=slot!=='home'&&tab?resolveTab(b,tab):null;
 return <Origin slot={slot}><Screen>{slot==='home'?<Home b={b} sections={cfg.home} onMore={()=>router.navigate('/workspace/more')}/>:target?<ViewBoundary>{target.projection?<ViewPanel b={b} o={target.object} index={-1} projectionId={target.projection}/>:target.index===undefined?<ObjectDetail b={b} o={target.object}/>:<ViewPanel b={b} o={target.object} index={target.index}/>}</ViewBoundary>:<Copy muted>{t('Unavailable target')}</Copy>}</Screen></Origin>;
}
export function WorkspaceDetail({slot,id}:{slot:WorkspaceSlot;id:string|undefined}){
 const cfg=useContext(Context),{t}=useLanguage(),b=cfg?.brain,o=b&&id?canonical(b,id):undefined;
 return <Origin slot={slot}><ObjectScreen tabbed>{b&&o&&!b.invalid?<ViewBoundary key={b.source.key+':'+o.id}><ObjectDetail b={b} o={o}/></ViewBoundary>:<Copy muted>{t('Object unavailable.')}</Copy>}</ObjectScreen></Origin>;
}
