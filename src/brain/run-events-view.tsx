import {useEffect,useMemo,useState,type ReactNode} from 'react';
import {Text,View} from 'react-native';
import {Pill,useLabel,wrap} from './controls';
import {useColors} from './design';
import {ColumnChart} from './chart';
import {GeographicView} from './geographic-view';
import {trackColumns,trackView} from './runs';
import {eventRoute,routeReference} from './run-events';
import {occurrence,usage} from './entity-graph';
import {timeGroup,type Range} from './activity';
import {deviceZone} from './instant';
import type {Brain,Obj} from './model';

const columns=trackColumns.slice(0,3);
export function EventMap({b,o}:{b:Brain;o:Obj}){
  const l=useLabel(),c=useColors(),proof=o.raw.provenance;
  const [attempt,load]=useState(0),[rows,set]=useState<string[][]|null>(),[failed,fail]=useState(false);
  useEffect(()=>{
    if(!attempt)return;
    let live=true;
    eventRoute(b.source,proof).then(data=>{if(live&&!b.invalid)set(data??null);},()=>{if(live)fail(true);});
    return ()=>{live=false;};
  },[attempt,b,proof]);
  if(!routeReference(b.source.label,proof))return <Text style={{color:c.muted}}>{l('No verified route reference in this repository.','このリポジトリに確認済みの経路参照がありません。')}</Text>;
  if(rows)return <GeographicView rows={rows} columns={columns} spec={trackView}/>;
  if(rows===null)return <Text style={{color:c.muted}}>{l('No matching activity with a supported GPS track.','該当する活動に表示可能なGPS経路がありません。')}</Text>;
  if(attempt&&!failed)return <Text style={{color:c.muted}}>{l('Loading route…','経路を読み込み中…')}</Text>;
  return <>{failed?<Text style={{color:c.muted}}>{l('Route unavailable or over 512 KiB.','経路を読み込めないか、512 KiBを超えています。')}</Text>:null}
    <Pill title={failed?l('Retry','再試行'):l('Show route','経路を表示')} press={()=>{fail(false);load(n=>n+1);}}/></>;
}

async function totals(b:Brain,items:Obj[],range:Range,live:()=>boolean){
  const key=(item:Obj)=>occurrence(item).on.slice(0,range==='all'?4:range==='year'?7:10);
  const buckets=new Map<string,number|null>();
  for(const item of items)buckets.set(key(item),null);
  const result=await usage(b,items,live,undefined,(item,meters)=>{
    const day=key(item);
    buckets.set(day,(buckets.get(day)??0)+Number(meters));
  });
  return {...result,chart:[...buckets].sort(([a],[b])=>a.localeCompare(b)).map(([label,m])=>({label,value:m===null?null:m/1000}))};
}

function Summary({b,items,range}:{b:Brain;items:Obj[];range:Range}){
  const l=useLabel(),c=useColors();
  const [attempt,start]=useState(0),[result,set]=useState<Awaited<ReturnType<typeof totals>>|null>();
  useEffect(()=>{
    if(!attempt)return;
    let live=true;
    totals(b,items,range,()=>live).then(r=>{if(live)set(r);},()=>{if(live)set(null);});
    return ()=>{live=false;};
  },[attempt,b,items,range]);
  if(result)return <>
    <Text style={{color:c.fg}}>{result.meters===null?'—':Number(result.meters)/1000+' km'} · {l('Measured ','距離あり ')}{result.measured} / {items.length}</Text>
    {result.measured?<ColumnChart items={result.chart} unit="km" title={l('Distance','走行距離')}/>:null}
  </>;
  if(attempt&&result!==null)return <Text style={{color:c.muted}}>{l('Calculating…','集計中…')}</Text>;
  return <>{result===null?<Text style={{color:c.muted}}>{l('Could not verify all runs. Try a shorter period.','全件を確認できませんでした。期間を短くしてお試しください。')}</Text>:null}
    <Pill title={l('Calculate distance','距離を集計')} press={()=>{set(undefined);start(n=>n+1);}}/></>;
}

export function RunEvents({b,items,render}:{b:Brain;items:Obj[];render:(items:Obj[])=>ReactNode}){
  const c=useColors(),l=useLabel();
  const [range,select]=useState<Range>('all'),[page,show]=useState(0);
  const groups=useMemo(()=>{
    const map=new Map<string,Obj[]>();
    for(const item of items){
      const key=range==='all'?'all':timeGroup(occurrence(item).on,range);
      if(!map.has(key))map.set(key,[]);
      map.get(key)!.push(item);
    }
    return [...map].sort(([a],[b])=>b.localeCompare(a));
  },[items,range]);
  const [label,rows]=groups[page]??groups[0];
  const labels={all:l('All','全期間'),year:l('Year','年'),month:l('Month','月'),week:l('Week','週')};
  return <>
    <View style={wrap}>{(Object.keys(labels) as Range[]).map(k=><Pill key={k} title={labels[k]} active={range===k} press={()=>{select(k);show(0);}}/>)}</View>
    <View style={wrap}>
      {page+1<groups.length?<Pill title={l('Older','前の期間')} press={()=>show(page+1)}/>:null}
      <Text style={{color:c.fg}}>{range==='all'?labels.all:label+(range==='week'?' 〜':'')} · {rows.length}{l(' runs','件')} · {deviceZone()}</Text>
      {page>0?<Pill title={l('Newer','次の期間')} press={()=>show(page-1)}/>:null}
    </View>
    <Summary key={range+label} b={b} items={rows} range={range}/>
    {render(rows)}
  </>;
}
