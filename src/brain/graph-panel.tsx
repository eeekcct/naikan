import {useEffect,useMemo,useState} from 'react';
import {Text,View} from 'react-native';
import {Input,Pill,useLabel,wrap} from './controls';
import {QuietRow,SectionTitle,useColors} from './design';
import {attributes,entityKind,connections,occurrence,usage,usageRecords} from './entity-graph';
import {UsageBudgetError} from './usage-records';
import {excerpt} from './graph-excerpt';
import {useOpenObject} from './tab-history-context';
import type {Brain,Obj} from './model';

const labels:Record<string,[string,string]>={
  'hardware:ram':['RAM','メモリ'],technology:['Technology','技術'],service:['Service','サービス'],character:['Character','登場人物'],
  'media-title':['Media title','作品名'],book:['Book','蔵書'],project:['Project','プロジェクト'],
  concept:['Concept','概念'],work:['Work','作品'],record:['Record','記録'],preference:['Preference','好み'],
  'life:request':['Request','申請'],'data:import':['Import','取り込み'],
  'life:reservation':['Reservation','予約'],'life:selection':['Choice','選択'],
  'tech:migration':['Migration','移行'],'tech:deployment':['Deployment','導入'],
  'life:cancellation':['Cancellation','取消'],'tech:update':['Update','更新'],
  item:['Item','個体'], 'product-model':['Product model','製品型'],organization:['Organization','組織'],
  person:['Person','人物'],place:['Place','場所'],purchase:['Purchase','購入'],sale:['Sale','売却'],
  transfer:['Transfer','譲渡'],run:['Run','ランニング'],use:['Use','使用'],failure:['Failure','故障'],
  'brain:price':['Total price','取引総額'],'brain:distance':['Distance','距離'],
  'brain:actor':['Actor','行為者'],'brain:instrument':['Equipment','使用したもの'],
  'brain:item':['Item','対象'],'brain:from':['From','譲渡元'],'brain:to':['To','取得者'],
  'brain:place':['Place','場所'],'brain:manufacturer':['Manufacturer','メーカー'],
  'brain:instance-of':['Model','製品型'],'brain:candidate':['Candidate','比較候補'],
  references:['Reference','参照'],depends_on:['Depends on','依存先'],related_to:['Related','関連'],
};
function Usage({b,items}:{b:Brain;items:Obj[]}){
  const l=useLabel(),c=useColors();
  const [attempt,start]=useState(0);
  const [result,set]=useState<Awaited<ReturnType<typeof usage>>|'error'|'budget'>();
  const [done,progress]=useState(0);
  useEffect(()=>{
    if(!attempt)return;
    let live=true;
    usage(b,items,()=>live,n=>{if(live)progress(n);}).then(value=>{if(live)set(value);},
      e=>{if(live)set(e instanceof UsageBudgetError?'budget':'error');});
    return ()=>{live=false;};
  },[attempt,b,items]);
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

export function GraphPanel({b,o}:{b:Brain;o:Obj}){
  const l=useLabel(),c=useColors(),open=useOpenObject();
  const [expanded,expand]=useState(false);
  const [filter,select]=useState(''),[eventPage,more]=useState(0);
  const [kind,choose]=useState(''),[query,change]=useState(''),[linkPage,show]=useState(0);
  const {history,links}=useMemo(()=>connections(b,o),[b,o]);
  const equipment=useMemo(()=>usageRecords(history),[history]);
  const entity=entityKind(o),event=occurrence(o),fields=attributes(o);
  const name=(key:string)=>Object.hasOwn(labels,key)?l(...labels[key]):key;
  const type=(item:Obj)=>entityKind(item)||item.type;
  const types=[...new Set(links.map(x=>type(x.item)))];
  const q=query.trim().toLowerCase();
  const matches=links.filter(({item})=>(!kind||kind===type(item))&&
    (!q||[item.title,...item.aliases].some(value=>value.toLowerCase().includes(q))));
  if(!entity&&!event.kind&&!fields.length&&!history.length&&!links.length)return null;
  const compact=!entity&&!event.kind&&o.content.length>0&&links.length+history.length>6;
  if(compact&&!expanded)return <Pill title={l('Connections','つながり')+' · '+(links.length+history.length)}
    press={()=>expand(true)}/>;
  const kinds=[...new Set(history.map(x=>occurrence(x.item).kind))];
  const rows=filter?history.filter(x=>occurrence(x.item).kind===filter):history;
  return <View style={{gap:8}}>
    {compact?<Pill title={l('Hide connections','つながりを閉じる')} press={()=>expand(false)}/>:null}
    {entity||event.kind?<Text style={{color:c.muted,fontSize:13}}>{[name(entity),name(event.kind),event.on].filter(Boolean).join(' · ')}</Text>:null}
    {fields.map(({key,value})=><View key={key} style={{...wrap,justifyContent:'space-between'}}>
      <Text style={{color:c.muted}}>{name(key)}</Text><Text selectable style={{color:c.fg,fontWeight:'600'}}>{value}</Text>
    </View>)}
    <Usage b={b} items={equipment}/>
    {links.length?<SectionTitle>{l('Connections','つながり')+' · '+matches.length}</SectionTitle>:null}
    {links.length>6&&types.length>1&&types.length<=12?<View style={wrap}>{['',...types].map(key=>
      <Pill key={key} title={key?name(key):l('All','すべて')} active={kind===key}
        press={()=>{choose(key);show(0);}}/>)}</View>:null}
    {links.length>12?<Input label={l('Find a connection','つながりを検索')} value={query} change={q=>{change(q);show(0);}}/>:null}
    <Pages count={matches.length} page={linkPage} go={show}/>
    {matches.slice(linkPage*20,(linkPage+1)*20).map(({item,direction,roles})=><View key={direction+':'+item.id}>
      <QuietRow label={item.title}
      detail={[name(type(item)),direction==='in'?l('From','参照元'):'',...roles.map(name)].filter(Boolean).join(' · ')} onPress={()=>open(item.id)}/>
      {entity&&direction==='in'&&item.content.some(x=>x.role==='primary'&&['text/markdown','text/plain'].includes(x.media_type))
        ?<SourcePreview b={b} item={item} target={o.id}/>:null}
    </View>)}
    {history.length?<SectionTitle>{l('History','関連する出来事')+' · '+history.length}</SectionTitle>:null}
    {kinds.length>1?<View style={wrap}>{['',...kinds].map(kind=><Pill key={kind} title={kind?name(kind):l('All','すべて')} active={filter===kind}
      press={()=>{select(kind);more(0);}}/>)}</View>:null}
    <Pages count={rows.length} page={eventPage} go={more}/>
    {rows.slice(eventPage*20,(eventPage+1)*20).map(({item})=>{
      const event=occurrence(item);
      return <QuietRow key={item.id} label={item.title} detail={(event.on||l('Undated','日時不明'))+' · '+name(event.kind)} onPress={()=>open(item.id)}/>;
    })}
  </View>;
}
