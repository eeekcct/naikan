import {runningEnabled} from './domains';
import {CONTEXT,contextRoles,eventActors,contextSection} from './entity-context';
import {directedName,PathSearch,EdgeDetails,ExternalLinks} from './graph-details';
import {pins} from './linked-relations';
import {usePageStart} from './viewer-controls';
import {useCallback,useEffect,useMemo,useRef,useState} from 'react';
import {useFocusEffect} from 'expo-router';
import {ScrollView,Text,View} from 'react-native';
import {Sheet,Input,Pill,useLabel,wrap} from './controls';
import {QuietRow,SectionTitle,useColors} from './design';
import {type Neighbor,attributes,entityKind,connections,occurrence,usage,usageRecords} from './entity-graph';
import {combineNeighbors,nextLinks,eventRows,filterLinks,rolesOf,groupLabels,groupLinks,linkType} from './entity-view';
import {UsageBudgetError} from './usage-records';
import {excerpt} from './graph-excerpt';
import {useOpenObject} from './tab-history-context';
import type {Brain,Obj} from './model';

import {labels} from './subject-labels';
function Usage({b,items,instrument}:{b:Brain;items:Obj[];instrument:string}){
  const l=useLabel(),c=useColors();
  const [attempt,start]=useState(0);
  const [result,set]=useState<Awaited<ReturnType<typeof usage>>|'error'|'budget'>();
  const [done,progress]=useState(0);
  useEffect(()=>{
    if(!attempt)return;
    let live=true;
    usage(b,items,()=>live,n=>{if(live)progress(n);},undefined,instrument).then(value=>{if(live)set(value);},
      e=>{if(live)set(e instanceof UsageBudgetError?'budget':'error');});
    return ()=>{live=false;};
  },[attempt,b,items,instrument]);
  if(!items.length)return null;
  if(result==='budget')return <Text style={{color:c.muted}}>{items.length}{l(' records · insufficient request budget. Reconnect or rebuild usage packs.','件 · 通信枠が不足しています。再接続するか集計用ファイルを更新してください。')}</Text>;
  if(!attempt||result==='error')return <Pill title={result==='error'?l('Retry calculation','集計を再試行'):l('Calculate usage','使用実績を集計')+' · '+items.length} press={()=>{progress(0);set(undefined);start(x=>x+1);}}/>;
  if(!result)return <Text style={{color:c.muted}}>{l('Checking records…','記録を確認中…')} {done} / {items.length}</Text>;
  return <View style={{gap:4}}>
    <Text style={{color:c.fg,fontSize:17,fontWeight:'600'}}>{l('Confirmed uses · ','確認済みの使用回数 · ')}{result.uses}
      {result.meters!==null?'   '+result.meters+' m':''}</Text>
    {result.runs>0?<Text style={{color:c.muted}}>{l('Runs with distance','距離のある走行')} {result.measured} / {result.runs}</Text>:null}
    {items.length>result.uses?<Text style={{color:c.muted}}>{l('Unconfirmed · ','未確認 · ')}{items.length-result.uses}</Text>:null}
  </View>;
}

function SourcePreview({b,item,target}:{b:Brain;item:Obj;target:string}){
  const l=useLabel(),c=useColors();
  const [visible,toggle]=useState(false),[text,setText]=useState<string|null>();
  useEffect(()=>{
    if(!visible)return;
    let live=true;
    excerpt(b,item,target,()=>live).then(value=>{if(live)setText(value??null);},()=>{if(live)setText(null);});
    return ()=>{live=false;};
  },[b,item,target,visible]);
  return <View style={{gap:6}}>
    <Pill title={visible?l('Close excerpt','抜粋を閉じる'):l('Read in context','参照箇所を読む')}
      press={()=>{setText(undefined);toggle(v=>!v);}}/>
    {visible?<Text selectable style={{color:c.fg,lineHeight:22}}>{text===undefined?l('Loading…','読み込み中…'):
      text??l('No verified excerpt. Open the source above.','抜粋を確認できません。上の参照元から本文を開けます。')}</Text>:null}
  </View>;
}

// Mount a small, fixed number of rows even at the end of long histories.
function Pages({count,page,go}:{count:number;page:number;go:(page:number)=>void}){
  const l=useLabel(),c=useColors();
  if(count<=20)return null;
  const pages=Math.ceil(count/20);
  return <View style={wrap}>
    {page>0?<Pill title={l('Previous','前へ')} press={()=>go(page-1)}/>:null}
    <Text style={{color:c.muted}}>{page+1} / {pages}</Text>
    {page+1<pages?<Pill title={l('Next','次へ')} press={()=>go(page+1)}/>:null}
  </View>;
}

type Label=(en:string,ja:string)=>string;
function label(l:Label,key:string){return Object.hasOwn(labels,key)?l(...labels[key]):key;}

function roleName(l:Label,direction:Neighbor['direction'],role:string,typed=false,context=false){
  const name=(!role.startsWith('brain:')||(contextRoles.includes(role)?context:typed))&&directedName(l,direction,role);
  if(name)return name;
  return (direction==='in'?l('Incoming · ','参照元 · '):l('Outgoing · ','参照先 · '))+label(l,role);
}

function Choices({value,options,choose,title,single=false}:{single?:boolean;value:string;options:Map<string,string>;choose:(key:string)=>void;title:string}){
  const l=useLabel();
  if(options.size<(single?1:2))return null;
  return <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{gap:6}}>
    <Pill title={title+' · '+l('All','すべて')} active={!value} press={()=>choose('')}/>
    {[...options].map(([key,text])=><Pill key={key} title={text} active={value===key} press={()=>choose(key)}/>)}
  </ScrollView>;
}

function relationNames(l:Label,row:Neighbor){
  return [...rolesOf([row]).values()].map(({direction,role})=>{
    const name=roleName(l,direction,role,row.typed,!!row.section);
    const count=(direction===row.direction?row.quantities:row.oppositeQuantities)?.[role];
    return count===undefined?name:name+' × '+count;
  });
}

function roleOptions(l:Label,items:Neighbor[]){
  return new Map([...rolesOf(items)].map(([key,{direction,role}])=>[key,roleName(l,direction,role,items[0]?.typed,!!items[0]?.section)]));
}

function ConnectionList({b,o,links}:{b:Brain;o:Obj;links:Neighbor[]}){
  const l=useLabel(),c=useColors(),open=useOpenObject();
  const [kind,choose]=useState(''),[role,assign]=useState(''),[query,change]=useState(''),[page,show]=useState(0);
  const types=useMemo(()=>new Set(links.map(x=>linkType(x.item))),[links]);
  const matched=useMemo(()=>filterLinks(links,kind,role,query),[links,kind,role,query]);
  const groups=useMemo(()=>groupLinks(o,matched),[o,matched]);
  const first=page*20;
  const {ref:pageRef,top:pageTop}=usePageStart();
  const [preview,peek]=useState<Obj>();
  const pages=<Pages count={matched.length} page={page} go={n=>{show(n);pageTop();}}/>;
  return <View ref={pageRef} collapsable={false} style={{gap:8}}>
    {preview?<Sheet title={l('Preview','プレビュー')} close={()=>peek(undefined)}>
      <SectionTitle>{preview.title}</SectionTitle>
      {preview.summary?<Text style={{color:c.fg}}>{preview.summary}</Text>:null}
      <Text style={{color:c.muted}}>{preview.tags.join(' · ')}</Text>
      <Pill wide active title={l('Open details','詳細を開く')} press={()=>{peek(undefined);open(preview.id);}}/>
    </Sheet>:null}
    <SectionTitle detail={matched.length+' / '+links.length}>{l('Connections','つながり')}</SectionTitle>
    <Choices title={l('Type','種類')} value={kind} options={new Map([...types].map(key=>[key,label(l,key)]))}
      choose={key=>{choose(key);show(0);}}/>
    <Choices title={l('Role','役割')} value={role} options={roleOptions(l,links)}
      choose={key=>{assign(key);show(0);}}/>
    {links.length>12?<Input label={l('Find a connection','つながりを検索')} value={query} change={q=>{change(q);show(0);}}/>:null}
    {!matched.length?<Text style={{color:c.muted}}>{l('No matching connections','条件に合うつながりはありません')}</Text>:null}
    {kind||role||query?<Pill title={l('Reset filters','絞り込みを解除')} press={()=>{choose('');assign('');change('');show(0);}}/>:null}
    {pages}
    {groups.map(({key,items,start})=>{
      if(start+items.length<=first||start>=first+20)return null;
      return <View key={key} style={{gap:5}}>
        <SectionTitle detail={groups.length>1?String(items.length):undefined}>{l(groupLabels[key][0],groupLabels[key][1])}</SectionTitle>
        {items.slice(Math.max(0,first-start),first+20-start).map(entry=>{
          const {item,direction}=entry;
          return <View key={direction+':'+item.id}>
            <QuietRow label={item.title} detail={[label(l,entry.section==='configuration'?entry.section:linkType(item)),...relationNames(l,entry)].join(' · ')}
              onPress={()=>peek(item)}/>
            <EdgeDetails b={b} o={o} row={entry}/>
            {entityKind(o)&&(direction==='in'||entry.opposite)&&item.content.some(x=>x.role==='primary'&&['text/markdown','text/plain'].includes(x.media_type))
              ?<SourcePreview b={b} item={item} target={o.id}/>:null}
          </View>;})}
      </View>;
    })}
    {pages}
  </View>;
}

function History({b,o,entity,history,purchases=false}:{purchases?:boolean;b:Brain;o:Obj;entity:string;history:Neighbor[]}){
  const l=useLabel(),open=useOpenObject(),c=useColors();
  const [filter,select]=useState(''),[role,assign]=useState(''),[page,more]=useState(0),[oldest,sort]=useState(false);
  const [actor,setActor]=useState('');
  const actors=useMemo(()=>{
    const options=new Map<string,string>(),byId=new Map<string,ReturnType<typeof eventActors>>();
    if(b.features.includes(CONTEXT))for(const {item} of history){
      const people=eventActors(b,item);
      byId.set(item.id,people);
      for(const [id,p] of people)options.set(id,p.title);
    }
    return {options,byId};
  },[b,history]);
  const kinds=useMemo(()=>new Set(history.map(x=>occurrence(x.item).kind)),[history]);
  const rows=useMemo(()=>eventRows(actor?history.filter(r=>actors.byId.get(r.item.id)?.has(actor)):history,filter,role,oldest),[history,actor,actors,filter,role,oldest]);
  const {ref:pageRef,top:pageTop}=usePageStart();
  const pages=<Pages count={rows.length} page={page} go={n=>{more(n);pageTop();}}/>;
  const heading=purchases?l('Purchase history','購入履歴'):['item','product-model'].includes(entity)?l('Equipment history','機材の履歴'):
    ['place','organization'].includes(entity)?l('Place and organization history','場所・事業者に関する記録'):
    l('History','関連する出来事');
  return <View ref={pageRef} collapsable={false} style={{gap:8}}>
    <SectionTitle detail={rows.length+' / '+history.length}>{heading}</SectionTitle>
    {actors.options.size?<Choices single title={l('Actor','行為者')} value={actor} options={actors.options}
      choose={id=>{setActor(id);more(0);}}/>:null}
    <Choices title={l('Event','出来事')} value={filter} options={new Map([...kinds].map(key=>[key,label(l,key)]))}
      choose={kind=>{select(kind);more(0);}}/>
    <Choices title={l('Role','役割')} value={role} options={roleOptions(l,history)}
      choose={key=>{assign(key);more(0);}}/>
    {history.length>1?<View style={wrap}>
      <Pill title={l('Newest first','新しい順')} active={!oldest} press={()=>{sort(false);more(0);}}/>
      <Pill title={l('Oldest first','古い順')} active={oldest} press={()=>{sort(true);more(0);}}/>
    </View>:null}
    {!rows.length?<Text style={{color:c.muted}}>{l('No matching events','条件に合う出来事はありません')}</Text>:null}
    {filter||role||actor?<Pill title={l('Reset filters','絞り込みを解除')} press={()=>{select('');assign('');setActor('');more(0);}}/>:null}
    {pages}
    {rows.slice(page*20,(page+1)*20).map(row=>{
      const {item}=row,event=occurrence(item);
      const people=[...(actors.byId.get(item.id)?.values()??[])].map(p=>p.title+(p.qualified?l(' (see evidence)','（根拠あり）'):''));
      return <View key={item.id}><QuietRow label={item.title}
        detail={[event.on||l('Undated','日時不明'),label(l,event.kind),...people,...relationNames(l,row)].join(' · ')}
        onPress={()=>open(item.id)}/><EdgeDetails b={b} o={o} row={row}/></View>;
    })}
    {pages}
  </View>;
}

function Explorer({b,root,close}:{b:Brain;root:Obj;close:()=>void}){
  const l=useLabel(),c=useColors(),open=useOpenObject();
  const [path,setPath]=useState<Neighbor[]>([]);
  const [query,change]=useState(''),[page,show]=useState(0),[kind,choose]=useState('');
  const current=path.at(-1)?.item??root;
  const next=useMemo(()=>combineNeighbors(nextLinks(b,root,path)),[b,root,path]);
  const options=useMemo(()=>new Set(next.map(row=>linkType(row.item))),[next]);
  const matches=useMemo(()=>filterLinks(next,kind,'',query),[next,kind,query]);
  type Frame={query:string;kind:string;page:number;offset:number;row:string};
  const frames=useRef<Frame[]>([]),offset=useRef(0);
  const [focused,focus]=useState(true);
  const [restored,highlight]=useState('');
  useFocusEffect(useCallback(()=>{
    focus(true);
    return ()=>focus(false);
  },[]));
  function move(steps:Neighbor[]){
    const depth=steps.length;
    if(depth>path.length){
      frames.current.push({query,kind,page,offset:offset.current,row:steps[depth-1].item.id});
      offset.current=0;highlight('');change('');choose('');show(0);
    }else{
      const frame=frames.current[depth];
      frames.current.length=depth;
      highlight(frame.row);change(frame.query);choose(frame.kind);show(frame.page);offset.current=frame.offset;
    }
    setPath(steps);
  }
  const trail=[root,...path.map(step=>step.item)];
  function turn(n:number){offset.current=0;show(n);}
  const back=()=>path.length?move(path.slice(0,-1)):close();
  if(!focused)return null;
  return <Sheet key={current.id+':'+page} title={l('Explore connections','つながりを辿る')} close={close} back={back} offset={offset}
    header={path.length?<Pill title={l('One step back','一つ戻る')} press={back}/>:undefined}
    footer={path.length?<Pill active title={l('Open details','詳細を開く')} press={()=>open(current.id)}/>:undefined}>
    {path.length?<View style={wrap}>
      {trail.slice(0,-1).map((item,i)=><Pill key={item.id} title={item.title}
        label={l('Return to ','戻る · ')+item.title} press={()=>move(path.slice(0,i))}/>)}
    </View>:null}
    <View style={{gap:5}}>
      {path.length?<Text style={{color:c.muted}}>{trail[trail.length-2].title+' · '+
        relationNames(l,path[path.length-1]).join(' · ')}</Text>:null}
      <Text style={{color:c.fg,fontSize:19,fontWeight:'600'}}>{current.title}</Text>
      {current.summary?<Text numberOfLines={3} style={{color:c.muted}}>{current.summary}</Text>:null}
    </View>
    {next.length?<SectionTitle detail={String(matches.length)}>{l('Next connections','ここから辿れる項目')}</SectionTitle>:null}
    {next.length>6?<Input label={l('Find by name or alias','名前・別名で検索')} value={query} change={q=>{change(q);show(0);}}/>:null}
    <Choices title={l('Type','種類')} options={new Map([...options].map(key=>[key,label(l,key)]))}
      value={kind} choose={key=>{choose(key);show(0);}}/>
    {!matches.length?<Text style={{color:c.muted}}>{next.length?l('No matches','該当する項目がありません'):
      l('No further connections on this path.','この経路の先につながりはありません。')}</Text>:null}
    <Pages count={matches.length} page={page} go={turn}/>
    {matches.slice(page*20,(page+1)*20).map(step=>{
      const {item,direction}=step,event=occurrence(item);
      const detail=[label(l,event.kind||linkType(item)),event.on,...relationNames(l,step)].filter(Boolean).join(' · ');
      return <QuietRow key={direction+':'+item.id} label={item.title} detail={detail}
        style={item.id===restored?{backgroundColor:c.fill}:undefined}
        accessibilityLabel={l('Explore ','辿る · ')+item.title+' · '+detail}
        onPress={()=>move([...path,step])}/>;
    })}
    <Pages count={matches.length} page={page} go={turn}/>
  </Sheet>;
}

export function GraphPanel({b,o}:{b:Brain;o:Obj}){
  const l=useLabel(),c=useColors();
  const [searching,search]=useState(false);
  const [exploring,explore]=useState(false);
  const [expanded,expand]=useState(false);
  const {history,links}=useMemo(()=>{
    const raw=connections(b,o);
    const merged=combineNeighbors([...raw.history,...raw.links]);
    return {history:merged.slice(0,raw.history.length),links:merged.slice(raw.history.length)};
  },[b,o]);
  const {purchases,rest}=useMemo(()=>{
    const purchases:Neighbor[]=[],rest:Neighbor[]=[];
    for(const row of history){
      if(row.section==='event'&&occurrence(row.item).kind==='purchase'&&row.roles.includes('brain:item'))purchases.push(row);
      else rest.push(row);
    }
    return {purchases,rest};
  },[history]);
  const equipment=useMemo(()=>usageRecords(history),[history]);
  const entity=entityKind(o),event=occurrence(o),fields=attributes(o);
  const name=(key:string)=>label(l,key);
  if(!entity&&!event.kind&&!fields.length&&!history.length&&!links.length&&!pins(o).length)return null;
  const compact=!entity&&!event.kind&&o.content.length>0&&links.length+history.length>6;
  if(compact&&!expanded)return <Pill title={l('Connections','つながり')+' · '+(links.length+history.length)}
    press={()=>expand(true)}/>;
  const eventsFirst=['place','organization','item','product-model','person'].includes(entity);
  const timeline=rest.length?<History b={b} o={o} entity={entity} history={rest}/>:null;
  const configuration=b.features.includes(CONTEXT)&&contextSection(o)==='configuration';
  return <View style={{gap:8}}>
    {compact?<Pill title={l('Hide connections','つながりを閉じる')} press={()=>expand(false)}/>:null}
    {entity||event.kind?<Text style={{color:c.muted,fontSize:13}}>{[name(entity),name(event.kind),event.on].filter(Boolean).join(' · ')}</Text>:null}
    {entity&&o.aliases.length?<Text selectable style={{color:c.muted}}>{l('Also known as · ','別名 · ')}{o.aliases.join(' · ')}</Text>:null}
    {links.length+history.length>0?<View style={wrap}>
      <Pill title={l('Explore connections','つながりを辿る')} press={()=>explore(true)}/>
      <Pill title={l('Shortest path','最短経路')} press={()=>search(true)}/>
      {runningEnabled(b.features)&&<Usage b={b} items={equipment} instrument={o.id}/>}
    </View>:null}
    <ExternalLinks o={o}/>
    {searching?<PathSearch b={b} root={o} close={()=>search(false)}/>:null}
    {exploring?<Explorer b={b} root={o} close={()=>explore(false)}/>:null}
    {configuration?<SectionTitle>{l('Configuration','構成記録')}</SectionTitle>:null}
    {purchases.length?<History purchases b={b} o={o} entity={entity} history={purchases}/>:null}
    {eventsFirst?timeline:null}
    {links.length?<ConnectionList b={b} o={o} links={links}/>:null}
    {!eventsFirst?timeline:null}
  </View>;
}
