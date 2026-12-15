import {clock} from './runs';
import {useLocalMap} from './offline-maps';
import {nearest,routeAxis,seriesFields} from './activity';
import {useReadingStyle} from './reading-style';
import {Pill,useLabel,wrap} from './controls';
import {useMemo,useState} from 'react';
import {View,Text,Pressable} from 'react-native';
import {geographicRows,geographicLayout,geographicProjection,coastSegments,clipSegment,initialViewport,type ScreenPoint} from './geographic';
import {coastline} from './coastline';
import type {Column} from './dataset';
import type {View as Spec} from './model';
import {useColors} from './design';
import {useLanguage} from './language';
export function GeographicView({rows,columns,spec}:{rows:string[][];columns:Column[];spec:Spec}){
 const {p:settings}=useReadingStyle(),l=useLabel();
 const c=useColors(),{t}=useLanguage(),[width,setWidth]=useState(0),[vp,setVp]=useState(initialViewport),[showCoast,setShowCoast]=useState(settings.coast),height=260;
 const model=useMemo(()=>geographicRows(rows,columns,spec),[rows,columns,spec]);
 const [index,choose]=useState(0),[field,select]=useState<number>();
 const {axis,points,distance}=useMemo(()=>routeAxis(model.segments,rows,columns),[model,rows,columns]);
 const fields=useMemo(()=>seriesFields(columns,rows,[spec.latitude,spec.longitude,columns[distance]?.name]),[columns,distance,rows,spec]);
 const metric=field??fields[0],current=points[index],row=current?rows[current.row]:undefined;
 const color=c.dark?'#6ddbc2':'#007563';
 const segments=geographicLayout(model.segments,width,height,vp),count=model.segments.reduce((n,s)=>n+s.length,0),project=useMemo(()=>geographicProjection(model.segments,width,height,vp),[model,width,vp]);
 const local=useLocalMap(project,width,height);
 const background=showCoast&&project?coastSegments(coastline,project,width,height):undefined;
 function line(a:ScreenPoint,b:ScreenPoint,key:string,color:string,weight:number){const clipped=clipSegment(a,b,width,height);if(!clipped)return null;const [q,p]=clipped,dx=p.x-q.x,dy=p.y-q.y,length=Math.hypot(dx,dy);return length>0?<View key={key} style={{position:'absolute',left:(q.x+p.x-length)/2,top:(q.y+p.y)/2-weight/2,width:length,height:weight,backgroundColor:color,transform:[{rotate:Math.atan2(dy,dx)+'rad'}]}}/>:null;}
 const controls=[{label:'Zoom in',run:()=>setVp(v=>({...v,zoom:Math.min(8,v.zoom*2)}))},{label:'Zoom out',run:()=>setVp(v=>({...v,zoom:Math.max(.125,v.zoom/2)}))},{label:'Map left',run:()=>setVp(v=>({...v,panX:Math.max(-4,v.panX-.2)}))},{label:'Map right',run:()=>setVp(v=>({...v,panX:Math.min(4,v.panX+.2)}))},{label:'Map up',run:()=>setVp(v=>({...v,panY:Math.max(-4,v.panY-.2)}))},{label:'Map down',run:()=>setVp(v=>({...v,panY:Math.min(4,v.panY+.2)}))},{label:'Fit route',run:()=>setVp(initialViewport)},{label:showCoast?'Hide coastline':'Show coastline',run:()=>setShowCoast(v=>!v)}];
 return <View style={{gap:8}}><Text style={{color:c.fg,fontWeight:'600'}}>{t(model.route?'Recorded route':'Recorded coordinates')}</Text><Text style={{color:c.muted,fontSize:12}}>{local.credit&&!showCoast?l('Offline map','オフライン地図'):t(showCoast?'Natural Earth coastline · low detail, offline':'Coordinate plot · no basemap or external service')}</Text><View onLayout={e=>setWidth(e.nativeEvent.layout.width)} style={{height,overflow:'hidden',backgroundColor:c.fill,borderRadius:8,borderWidth:1,borderColor:c.line}}>{local.lines}{background?.segments.map(([a,b],i)=>line(a,b,'coast:'+i,c.muted,1))}{segments.flatMap((s,j)=>s.flatMap((p,i)=>{const q=s[i-1];return [model.route&&q?line(q,p,j+':l:'+i,color,3):null,p.x>=0&&p.x<=width&&p.y>=0&&p.y<=height?<View key={j+':p:'+i} style={{position:'absolute',left:p.x-2,top:p.y-2,width:4,height:4,borderRadius:2,backgroundColor:color}}/>:null];}))} {current&&project&&model.route?<View style={{position:'absolute',width:16,height:16,borderRadius:8,backgroundColor:color,borderWidth:3,borderColor:c.bg,left:project(current).x-8,top:project(current).y-8}}/>:null}
 {!count?<Text style={{color:c.muted,padding:16}}>{t('No valid coordinates.')}</Text>:null}</View>
 {local.credit}
 {model.route&&row?<View style={{gap:8}}>
  <Text style={{fontWeight:'600',color:c.fg}}>{distance>=0?row[distance]+' '+(columns[distance].unit??columns[distance].name):l('Point ','地点 ')+(index+1)+' / '+points.length}  ·  {row[columns.findIndex(c=>c.name===spec.order_by)]}</Text>
  <View style={wrap}>{fields.map(i=><Pill key={i} title={t(columns[i].name)} active={metric===i} press={()=>select(i)}/>)}</View>
  {metric!==undefined?<><Text style={{fontSize:20,color:c.fg}}>{row[metric]?columns[metric].unit==='s/km'?clock(Number(row[metric]))+' /km':row[metric]+' '+(columns[metric].unit??''):'—'}</Text>
   <Series axis={axis} values={points.map(p=>rows[p.row][metric]?Number(rows[p.row][metric]):null)} selected={index} choose={choose}/></>:null}
  <View style={wrap}>
   {index>0?<Pill title={l('Previous point','前の地点')} press={()=>choose(index-1)}/>:null}
   {index+1<points.length?<Pill title={l('Next point','次の地点')} press={()=>choose(index+1)}/>:null}
  </View>
 </View>:null}
 <View style={{flexDirection:'row',flexWrap:'wrap',gap:6}}>{controls.map(x=><Pressable key={x.label} accessibilityRole="button" onPress={x.run} style={{padding:10,minHeight:44,borderRadius:6,backgroundColor:c.fill}}><Text style={{color:c.fg,fontSize:12}}>{t(x.label)}</Text></Pressable>)}</View>{background?.limited?<Text style={{color:c.muted,fontSize:12}}>{t('Coastline display limited.')}</Text>:null}<Text style={{color:c.muted,fontSize:12}}>{count} / {model.rows} {t('valid points')} · {t('Missing/invalid coordinates: ')}{model.missingCoordinates}{model.route?' · '+t('Missing/invalid times: ')+(model.missingTime+model.invalidTime):''}</Text></View>;
}

function Series({axis,values,selected,choose}:{axis:number[];values:(number|null)[];selected:number;choose:(v:number)=>void}){
 const [width,set]=useState(0),c=useColors(),l=useLabel();
 const present=values.filter((v):v is number=>v!==null),min=Math.min(...present),max=Math.max(...present);
 if(!present.length)return null;
 const x=(i:number)=>4+(axis[i]-axis[0])/(axis[axis.length-1]-axis[0]||1)*(width-8);
 const y=(value:number)=>86-((value-min)/(max-min||1))*78;
 const color=c.dark?'#6ddbc2':'#007563';
 return <View style={{gap:6}}>
  <View accessibilityRole="adjustable" accessibilityLabel={l('Position on route','ルート上の位置')}
   accessibilityValue={{min:1,max:axis.length,now:selected+1}}
   accessibilityActions={[{name:'increment'},{name:'decrement'}]} onAccessibilityAction={e=>choose(Math.min(axis.length-1,Math.max(0,selected+(e.nativeEvent.actionName==='increment'?1:-1))))}
   accessible onLayout={e=>set(e.nativeEvent.layout.width)} style={{height:96,backgroundColor:c.fill,borderRadius:10,overflow:'hidden'}}>
   {width>8?<View pointerEvents="none" style={{position:'absolute',inset:0}}>
    {values.map((v,i)=>{
     if(v===null)return null;
     const prev=values[i-1];
     if(prev==null)return <View key={i} style={{position:'absolute',width:3,height:3,left:x(i)-1.5,top:y(v)-1.5,backgroundColor:color}}/>;
     const dx=x(i)-x(i-1),dy=y(v)-y(prev),len=Math.hypot(dx,dy);
     return <View key={i} style={{position:'absolute',width:len+1,height:2,left:(x(i)+x(i-1)-len)/2,top:(y(v)+y(prev))/2-1,backgroundColor:color,transform:[{rotate:Math.atan2(dy,dx)+'rad'}]}}/>;
    })}
    <View style={{position:'absolute',top:0,bottom:0,left:x(selected),width:1,backgroundColor:c.fg}}/>
   </View>:null}
   <Pressable accessible={false} style={{position:'absolute',inset:0}} onPress={e=>choose(nearest(axis,(e.nativeEvent.locationX-4)/Math.max(1,width-8)))}/>
  </View>
  <Text style={{color:c.muted,fontSize:12}}>{min} – {max}</Text>
 </View>;
}
