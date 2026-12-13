import {useState} from 'react';
import {View,Text} from 'react-native';
import {geographicRows,geographicLayout} from './geographic';
import type {Column} from './dataset';
import type {View as Spec} from './model';
import {useColors} from './design';
import {useLanguage} from './language';
export function GeographicView({rows,columns,spec}:{rows:string[][];columns:Column[];spec:Spec}){
 const c=useColors(),{t}=useLanguage(),[width,setWidth]=useState(0),height=260;
 const model=geographicRows(rows,columns,spec),segments=geographicLayout(model.segments,width,height),count=model.segments.reduce((n,s)=>n+s.length,0);
 return <View style={{gap:8}}><Text style={{color:c.fg,fontWeight:'600'}}>{t(model.route?'Recorded route':'Recorded coordinates')}</Text><Text style={{color:c.muted,fontSize:12}}>{t('Coordinate plot · no basemap or external service')}</Text><View onLayout={e=>setWidth(e.nativeEvent.layout.width)} style={{height,overflow:'hidden',backgroundColor:c.fill,borderRadius:8,borderWidth:1,borderColor:c.line}}>{segments.flatMap((s,j)=>s.flatMap((p,i)=>{
 const q=s[i-1],dx=q?p.x-q.x:0,dy=q?p.y-q.y:0,length=Math.hypot(dx,dy);
 return [model.route&&q&&length>0?<View key={j+':l:'+i} style={{position:'absolute',left:(q.x+p.x-length)/2,top:(q.y+p.y)/2-1,width:length,height:2,backgroundColor:c.accent,transform:[{rotate:Math.atan2(dy,dx)+'rad'}]}}/>:null,<View key={j+':p:'+i} style={{position:'absolute',left:p.x-2,top:p.y-2,width:4,height:4,borderRadius:2,backgroundColor:c.accent}}/>];
 }))}{!count?<Text style={{color:c.muted,padding:16}}>{t('No valid coordinates.')}</Text>:null}</View><Text style={{color:c.muted,fontSize:12}}>{count} / {model.rows} {t('valid points')} · {t('Missing/invalid coordinates: ')}{model.missingCoordinates}{model.route?' · '+t('Missing/invalid times: ')+(model.missingTime+model.invalidTime):''}</Text></View>;
}
