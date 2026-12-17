import {contextRoles,CONTEXT} from './entity-context';
import {useEffect,useMemo,useRef,useState} from 'react';
import {Text,View} from 'react-native';
import {Input,Pill,Sheet,useLabel,wrap} from './controls';
import {QuietRow,SectionTitle,useColors} from './design';
import {canonical,current,type Brain,type Obj} from './model';
import {edgeProofs,pins,TYPED,type Proof,type Pin} from './linked-relations';
import {traverse} from './traversal';
import {useOpenObject} from './tab-history-context';
import {useLibrary} from './session';
import {resolvePin,type Grant,type Resolution} from './external-link';
import {names} from './subject-labels';
import type {Neighbor} from './entity-graph';

type Label=(en:string,ja:string)=>string;
const directed:Record<string,[string,string,string,string]>={
  'brain:configuration-of':['System','構成対象','Configuration','構成記録'],
  'brain:component':['Component','構成要素','Included in','構成に含まれる'],
  'brain:seller':['Seller','販売者','Sold in','販売した取引'],
  'brain:provider':['Provider','提供元','Provides','提供しているもの'],
  'brain:implemented-in':['Implemented in','実装技術','Used to implement','実装に利用'],
  'brain:located-in':['Location','所在地','Located here','この場所にあるもの'],
  references:['References','参照先','Referenced by','参照元'],
  part_of:['Part of','所属先','Contains','所属する項目'],
  depends_on:['Depends on','依存先','Required by','依存元'],
  'brain:based-on':['Based on','原作','Adaptations','派生作品'],
  'brain:lead':['Lead','中心人物','Leads in','中心となる作品'],
  'brain:character-of':['Character of','所属作品','Characters','登場人物'],
  'brain:about':['Subject','主題','Discussed in','主題にした資料'],
  'brain:uses':['Uses','利用先','Used by','利用プロジェクト'],
  'brain:lists':['Listed titles','掲載作品','Listed by','掲載元'],
};
export function directedName(l:Label,side:'in'|'out',role:string){
  if(!Object.hasOwn(directed,role))return;
  const [a,b,c,d]=directed[role];
  return side==='out'?l(a,b):l(c,d);
}
function description(l:Label,b:Brain,side:'in'|'out',role:string){
  const name=(!role.startsWith('brain:')||b.features.includes(contextRoles.includes(role)?CONTEXT:TYPED))&&directedName(l,side,role);
  const term=names(role);
  return name||(term?l(...term):role);
}
function ProofView({proof}:{proof:Proof}){
  const c=useColors(),l=useLabel(),p=proof.provenance;
  const names:Record<string,string>={high:'高',medium:'中',low:'低',confirmed:'確認済み',disputed:'異議あり',unreviewed:'未確認',
    observation:'観測',statement:'記述',inference:'推定',hypothesis:'仮説',opinion:'意見',mixed:'複合'};
  const term=(s:string)=>l(s,names[s]??s);
  return <View style={{gap:4}}>
    <Text style={{color:c.fg}}>{term(p.assertion)} · {term(p.review)} · {l('Confidence ','確度 ')}{proof.confidence?term(proof.confidence):l('unknown','不明')}</Text>
    {proof.valid_from?<Text style={{color:c.muted}}>{l('From (inclusive) ','開始（含む） ')}{proof.valid_from}</Text>:null}
    {proof.valid_until?<Text style={{color:c.muted}}>{l('Until (exclusive) ','終了（含まない） ')}{proof.valid_until}</Text>:null}
    {proof.condition?<Text selectable style={{color:c.fg}}>{l('Condition · ','条件 · ')}{proof.condition}</Text>:null}
    {p.sources.map((s,i)=><Text key={i} selectable style={{color:c.muted}}>{[s.locator??s.object,s.revision?'rev. '+s.revision:'',s.selector].filter(Boolean).join(' · ')}</Text>)}
  </View>;
}
export function EdgeDetails({b,o,row}:{b:Brain;o:Obj;row:Neighbor}){
  const l=useLabel(),c=useColors();
  const [visible,show]=useState(false);
  const [data,set]=useState<{side:'in'|'out';proof:Proof;role:string}[]|null>();
  useEffect(()=>{
    if(!visible)return;
    let live=true;
    const result=(['in','out'] as const).map(async side=>{
      if(!(side===row.direction?row.qualified:row.oppositeQualified))return [];
      const [owner,target]=side==='out'?[o,row.item]:[row.item,o];
      const edges=await edgeProofs(b,owner,target.id);
      return edges.map(e=>({side,proof:e.evidence!,role:e.type}));
    });
    Promise.all(result).then(groups=>{if(live)set(groups.flat());},()=>{if(live)set(null);});
    return ()=>{live=false;};
  },[b,o,row,visible]);
  if(!row.qualified&&!row.oppositeQualified)return null;
  return <View style={{gap:5}}>
    <Pill title={visible?l('Close evidence','根拠を閉じる'):l('Show evidence','関係の根拠を見る')} press={()=>{set(undefined);show(v=>!v);}}/>
    {visible?data?.length?data.map(({side,proof,role})=><View key={side+role} style={{gap:4}}>
      <Text style={{color:c.fg,fontWeight:'600'}}>{description(l,b,side,role)}</Text>
      <ProofView proof={proof}/>
    </View>):<Text style={{color:c.muted}}>{data===undefined?l('Checking…','確認中…'):l('Evidence unavailable','根拠を確認できません')}</Text>:null}
  </View>;
}

export function PathSearch({b,root,close}:{b:Brain;root:Obj;close:()=>void}){
  const l=useLabel(),c=useColors(),open=useOpenObject();
  const [query,change]=useState(''),[goal,choose]=useState(''),[depth,setDepth]=useState(4);
  const matches=useMemo(()=>{
    const q=query.trim().normalize('NFKC').toLowerCase(),items:Obj[]=[];
    if(q)for(const o of b.objects.values()){
      if(o.id!==root.id&&o.status==='active'&&[o.title,o.id,...o.aliases].some(s=>s.normalize('NFKC').toLowerCase().includes(q))&&current(b,o))items.push(o);
      if(items.length===12)break;
    }
    return items;
  },[b,query,root]);
  const result=useMemo(()=>{
    if(!goal)return;
    try{return traverse(b,root.id,{goal,depth,maxNodes:5000,maxEdges:20000});}catch{return null;}
  },[b,root,goal,depth]);
  return <Sheet title={l('Shortest path','最短経路')} close={close} back={()=>goal?choose(''):close()}>
    <SectionTitle>{root.title}</SectionTitle>
    <Input label={l('Destination name, alias or ID','目的地の名前・別名・ID')} value={query} change={q=>{change(q);choose('');}}/>
    {!goal?matches.map(o=><QuietRow key={o.id} label={o.title} detail={o.id} onPress={()=>choose(o.id)}/>):null}
    {!goal&&query.trim()&&!matches.length?<Text style={{color:c.muted}}>{l('No matching items','該当する項目がありません')}</Text>:null}
    {goal?<><Text style={{color:c.fg}}>{l('To · ','目的地 · ')}{b.objects.get(goal)?.title}</Text>
      <View style={wrap}>{[2,4,8].map(n=><Pill key={n} title={l('Up to '+n+' steps',n+'段階まで')} active={depth===n} press={()=>setDepth(n)}/>)}</View>
      <Text style={{color:c.muted}}>{!result?l('Graph unavailable','探索できません'):result.coverage==='partial'?
        l('Search limit reached. Results are incomplete.','探索上限に達したため、経路の有無は未確認です。'):result.path===null?
        l('No path within this depth','指定した深さまでに経路はありません'):l('Connections do not prove an indirect relationship.','経路は間接的な関係の根拠にはなりません。')}</Text>
      {result?.path?.map(step=><QuietRow key={step.id} label={step.depth+'. '+canonical(b,step.id)!.title}
        detail={(step.direction==='in'?'← ':'→ ')+step.roles.map(role=>description(l,b,step.direction,role)).join(' · ')+(step.qualified_roles?l(' · Evidence',' · 根拠あり'):'')}
        onPress={()=>{close();open(step.id);}}/>)}
      <Pill title={l('Change destination','目的地を変更')} press={()=>choose('')}/></>:null}
  </Sheet>;
}

function PinCheck({o,pin,close}:{o:Obj;pin:Pin;close:()=>void}){
  const l=useLabel(),c=useColors(),s=useLibrary();
  const [grant,prepare]=useState<Grant>(),[result,set]=useState<Resolution>(),[busy,wait]=useState(false);
  const [query,change]=useState('');
  const active=useRef<AbortController|null>(null);
  useEffect(()=>()=>active.current?.abort(),[]);
  const repos=s.account.repositories.filter(r=>r.identity!==s.library?.repository?.identity&&r.name.toLowerCase().includes(query.toLowerCase()));
  async function select(id:string){
    active.current?.abort();
    const controller=new AbortController();
    active.current=controller;
    wait(true);
    try{
      const source=await s.externalMetadata(id,controller.signal);
      if(!controller.signal.aborted)prepare({source,snapshot:source.key});
    }catch{if(!controller.signal.aborted)set({status:'unavailable',coverage:'partial'});}
    finally{if(!controller.signal.aborted)wait(false);}
  }
  async function verify(){
    const controller=active.current;
    if(!controller||controller.signal.aborted)return;
    wait(true);
    const answer=await resolvePin(o,pin,grant);
    if(!controller.signal.aborted){set(answer);wait(false);}
  }
  return <Sheet title={l('External reference','別のBrainへの参照')} close={close}>
    <Text selectable style={{color:c.fg}}>{pin.brain} / {pin.target} · rev. {pin.revision}</Text>
    <Text selectable style={{color:c.muted}}>{pin.sha256}</Text>
    {pin.evidence?<ProofView proof={pin.evidence}/>:null}
    {busy?<Text style={{color:c.muted}}>{l('Checking…','確認中…')}</Text>:result?
      <Text style={{color:c.fg}}>{result.status==='resolved'?result.title+' · '+result.type:l('Unavailable · incomplete','照合できませんでした（未確認）')}</Text>:grant?
      <><Text selectable style={{color:c.muted}}>{grant.snapshot}</Text>
      <Pill title={l('Allow metadata checks for this snapshot once','この版のメタデータ照合を今回だけ許可')} press={verify}/></>:
      <><Text style={{color:c.muted}}>{l('Choose a repository to check its revision. No automatic lookup.','リポジトリを選ぶと現在の版を確認します。自動検索はしません。')}</Text>
      <Input label={l('Repository name','リポジトリ名')} value={query} change={change}/>
      {repos.slice(0,12).map(r=><Pill key={r.identity} title={r.name} press={()=>select(r.identity)}/>)}
      {!repos.length?<Text style={{color:c.muted}}>{l('No authorized repository available','選択できるリポジトリがありません')}</Text>:null}</>}
  </Sheet>;
}
export function ExternalLinks({o}:{o:Obj}){
  const l=useLabel(),[pin,select]=useState<Pin>(),[limit,more]=useState(10);
  const links=pins(o);
  if(!links.length)return null;
  return <>
    <SectionTitle detail={String(links.length)}>{l('Other Brains','別のBrainへの参照')}</SectionTitle>
    {links.slice(0,limit).map((p,i)=><QuietRow key={i} label={p.brain+' / '+p.target}
      detail={(contextRoles.includes(p.type)?p.type:directedName(l,'out',p.type)??p.type)+' · rev. '+p.revision} onPress={()=>select(p)}/>)}
    {limit<links.length?<Pill title={l('Show more','もっと見る')} press={()=>more(n=>n+10)}/>:null}
    {pin?<PinCheck o={o} pin={pin} close={()=>select(undefined)}/>:null}
  </>;
}
