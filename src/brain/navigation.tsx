import {newestFirst} from './updates';
import {ChapterRoute} from './reader-tools';
import {TabMemory,type ViewMemory} from './tab-memory';
import {HomeDrag} from './home-drag';
import {ReadingOptions} from './reading-style';
import {normalizeClientId} from './client-id';
import {Browse} from './browse';
import {SheetHost,Empty,Input,Pill,Sheet,Skeleton,useLabel,row} from './controls';
import {normalize} from './catalog';
import {bodySearch} from './body-search';
import type {SnapshotStatus} from './snapshot-status';
import {DiagnosticsPanel} from './diagnostics-panel';
import {hasLegacyCopies,deleteLegacyCopies} from './source-storage';
import {useLanguage} from './language';
import {useCallback,useEffect,useMemo,useRef,useState} from 'react';
import {BackHandler,Platform,AccessibilityInfo,Alert,Image,Linking,Pressable,Text,TextInput,View} from 'react-native';
import {SafeAreaView} from 'react-native-safe-area-context';
import {Glyph,SectionTitle,QuietRow} from './design';
import {router,useFocusEffect} from 'expo-router';
import {useLibrary} from './session';
import {openVerification,copyVerificationCode} from './account-session';
import type {ConnectionStage} from './connection-error';
import {HistoryOrigin,useShelfRegistration,useTabHistory} from './tab-history-context';
import {canonical,active,search,views,type Brain,type Obj} from './model';
import {Action,Copy,Heading,Objects,ObjectDetail,Screen,ViewBoundary,ViewPanel,useColors} from './ui';
import {shelfDestination,encodePins,readPins,entryTab,decodeTabs,defaultTabs,resolveTab,scope,ICONS,tabId,type Tab} from './tabs';
import {readTabs,writeTabs} from './tab-storage';
import {HOME_SECTIONS,defaultHome,decodeHome,dropHome,moveHome,type HomeSection} from './home-preferences';
import {readHome,writeHome} from './home-storage';

function Section({title}:{title:string}){return <SectionTitle>{title}</SectionTitle>;}
function LanguageSettings(){const {t,preference,choose,warning}=useLanguage(),c=useColors();return <><Section title={t('Language')}/><View style={{flexDirection:'row',flexWrap:'wrap',gap:8}}>{(['system','ja','en'] as const).map(p=><Pressable key={p} accessibilityRole="button" accessibilityState={{selected:preference===p}} onPress={()=>choose(p)} style={{backgroundColor:preference===p?c.accent:c.fill,padding:12,minHeight:44,borderRadius:9}}><Text style={{color:preference===p?c.onAccent:c.fg}}>{p==='system'?t('System'):p==='ja'?'日本語':'English'}</Text></Pressable>)}</View>{warning?<Copy muted>{t(warning)}</Copy>:null}</>;}
function ClientIdSettings(){const {t}=useLanguage(),l=useLabel();const s=useLibrary(),c=useColors(),[draft,setDraft]=useState(s.account.clientId??'');
 let id='';
 try{id=normalizeClientId(draft);}catch{/* Display validation next to this input. */}
 const changed=!!id&&id!==s.account.clientId;
 return <View style={{gap:8}}><Copy muted size={12}>{t('Create your own read-only GitHub App, enable Device Flow and install it on the repositories you choose. Enter only its public Client ID.')}</Copy><TextInput accessibilityLabel={t('GitHub App Client ID')} value={draft} onChangeText={setDraft} editable={!!s.account.configurationReady&&!s.account.working&&!s.busy} autoCapitalize="none" autoCorrect={false} maxLength={100} placeholder="GitHub App Client ID" placeholderTextColor={c.muted} style={{color:c.fg,backgroundColor:c.fill,padding:12,borderRadius:8}}/>
 {draft&&!id?<Text accessibilityLiveRegion="polite" style={{color:c.fg}}>{l('Check the Client ID. A numeric App ID cannot be used.','Client IDを確認してください。数字だけのApp IDは使えません。')}</Text>:null}
 {s.account.configurationReady&&!s.account.working&&!s.busy?<><Pressable accessibilityRole="button" disabled={!changed} accessibilityState={{disabled:!changed}} onPress={()=>s.configureAccount(id)} style={{minHeight:44,justifyContent:'center',borderRadius:9,backgroundColor:c.fill,paddingHorizontal:14}}><Text style={{color:changed?c.accent:c.muted}}>{t('Save Client ID')}</Text></Pressable>{s.account.clientId||s.account.configurationBlocked?<Action label={t('Remove Client ID')} onPress={()=>{setDraft('');s.configureAccount('');}}/>:null}<Copy muted size={12}>{t('Changing or removing the Client ID signs out the current account on this device.')}</Copy></>:<Copy muted>{t('Loading…')}</Copy>}</View>;
}
function DeviceChallenge({code}:{code:string}){
 const {t}=useLanguage(),c=useColors();
 const [browserError,setBrowserError]=useState(false),[copied,setCopied]=useState(false);
 const attempt=useRef(0);
 const reset=useRef<ReturnType<typeof setTimeout>|undefined>(undefined);
 useEffect(()=>()=>{attempt.current+=1;clearTimeout(reset.current);},[]);
 async function copy(){
  const id=++attempt.current;
  const ok=await copyVerificationCode(code).catch(()=>false);
  if(id!==attempt.current)return;
  clearTimeout(reset.current);
  setCopied(ok);
  if(!ok){
   Alert.alert(t('Could not copy code. Long-press the code to select it.'));
   return;
  }
  AccessibilityInfo.announceForAccessibility(t('Authorization code copied.'));
  reset.current=setTimeout(()=>setCopied(false),2000);
 }
 const label=t('Copy authorization code');
 return <>
  <Copy>{t('Enter this code on GitHub:')}</Copy>
  <Copy size={28}>{code}</Copy>
  <Pressable accessibilityRole="button" accessibilityLabel={label} onPress={copy}
   style={({pressed})=>({...row,minHeight:44,paddingVertical:10,paddingHorizontal:14,gap:12,backgroundColor:pressed?c.line:c.fill,borderRadius:9})}>
   <Text style={{flex:1,color:c.accent,fontSize:15,fontWeight:'500'}}>{label}</Text>
   <View style={{width:20,height:20}}><Glyph name={copied?'check':'copy'} color={c.accent} size={20}/></View>
  </Pressable>
  <Action label={t('Open GitHub authorization')} onPress={()=>{setBrowserError(false);void openVerification().catch(()=>setBrowserError(true));}}/>
  <Copy muted size={12}>https://github.com/login/device</Copy>
  {browserError?<Copy muted>{t('Could not open the browser. Open the address manually.')}</Copy>:null}
 </>;
}
const stageLabel:Record<ConnectionStage,string>={authorization:'Authorization check',repository:'Repository metadata',commit:'Commit resolution',tree:'Git tree',blob:'Git blob',brain:'Brain manifest or index',session:'Session'};
function ConnectionIssuePanel(){const {t}=useLanguage(),{connectionIssue:issue}=useLibrary();if(!issue)return null;return <View style={{gap:4}}><Copy muted size={13}>{t('Connection diagnostics')}</Copy><Copy size={13}>{t(stageLabel[issue.stage])} · {t(issue.reason)}{issue.status!==undefined?' · HTTP '+issue.status:''}</Copy><Copy muted size={12}>{t('Diagnostics omit repository names, response bodies and credentials.')}</Copy></View>;}
function AccountPanel(){
 const {t}=useLanguage(),s=useLibrary(),[show,set]=useState(false);
 return <><QuietRow icon="settings" label={t('GitHub account')} detail={s.library?.repository?.name} onPress={()=>set(!show)}/>
 {show?<><ClientIdSettings key={s.account.clientId??''}/><Action label={t('Reload authorized repositories')} onPress={s.reloadAccount}/><Action label={t('Sign out of GitHub on this device')} onPress={s.logout}/></>:null}</>;
}
function RepositoryList({compact=false}:{compact?:boolean}){
 const s=useLibrary(),{t}=useLanguage(),l=useLabel(),c=useColors();
 const [expanded,expand]=useState(!compact),[query,search]=useState(''),[limit,more]=useState(compact?5:50),[failed,setFailed]=useState(false);
 const access=s.account,selected=s.library?.repository?.identity;
 const matches=access.repositories.filter(r=>normalize(r.name).includes(normalize(query)));
 const reload=<Pill title={t('Reload authorized repositories')} press={s.reloadAccount}/>;
 if(access.inventory!=='ready')return <Empty icon="refresh" title={l('Check your connection','接続を確認してください')} hint={t('Repository access could not be verified. Check your connection and reload.')}>{reload}</Empty>;
 if(!access.repositories.length)return <Empty icon="folder" title={l('No repositories','リポジトリがありません')} hint={t('No authorized repositories. Install the GitHub App on a repository and reload.')}>
 <Pill title={l('GitHub App settings','GitHub App のアクセス設定')} press={()=>{void Linking.openURL('https://github.com/settings/installations').catch(()=>setFailed(true));}}/>
 {failed?<Copy muted size={12}>https://github.com/settings/installations</Copy>:null}{reload}</Empty>;
 return <>
 <Input label={l('Find a repository','リポジトリを検索')} value={query} change={v=>{search(v);more(expanded?50:5);}}/>
 <View>{matches.slice(0,limit).map(r=><Pressable key={r.identity} accessibilityRole="button" accessibilityLabel={r.name+' · '+t(r.private?'Private repository':'Public repository')} accessibilityState={{selected:selected===r.identity}} onPress={()=>s.openRepository(r.identity)}
 style={{...row,gap:12,minHeight:53,borderBottomWidth:1,borderColor:c.line}}>
 <Glyph name={r.private?'lock':'folder'} color={c.muted} size={19}/><Text style={{flex:1,fontSize:15,color:c.fg}}>{r.name}</Text>{selected===r.identity?<Glyph name="check" color={c.fg} size={20}/>:null}</Pressable>)}</View>
 {!matches.length?<Copy muted>{l('No results','該当するリポジトリがありません')}</Copy>:null}
 {matches.length>limit?<Pill title={limit===5?l('View all repositories','すべてのリポジトリを見る'):t('Show more · ')+limit+' / '+matches.length} press={()=>{expand(true);more(expanded?limit+50:50)}}/>:null}
 {!compact?reload:null}
 </>;
}
function Connect(){
 const s=useLibrary(),a=s.account,{t,language}=useLanguage(),c=useColors(),l=useLabel();
 const [draft,set]=useState(a.clientId??''),[edit,editing]=useState(false),[help,expand]=useState(false);
 const [languages,choose]=useState(false),[details,explain]=useState(false),[invalid,warn]=useState(false);
 const current=a.signedIn&&a.inventory==="ready"?a.repositories.find(r=>r.identity===s.connecting):undefined;
 const input=!s.accountEnabled||edit;
 function submit(){
 if(!input){s.login();return;}
 try{s.login(normalizeClientId(draft));}catch{warn(true);}
 }
 return <>
 <View style={row}><Image source={require('../../assets/images/naikan-icon.png')} style={{width:32,height:32,borderRadius:7}}/>
 <Text style={{flex:1,color:c.fg,fontWeight:'600',fontSize:19}}>Naikan</Text><Pill title={language==='ja'?'日本語 ▾':'English ▾'} press={()=>choose(!languages)}/></View>
 {languages?<LanguageSettings/>:null}
 {s.busy?<>{current?<Section title={current.name}/>:null}
 <View style={{...row,justifyContent:'space-between'}}><Copy muted size={13}>{s.opening==='brain'?l('Reading index','索引を読み込み中'):s.opening==='repository'?t('Repository metadata'):s.refreshing?l('Syncing…','同期中…'):t('Authorization check')}</Copy><Pill title={t('Cancel')} press={s.cancel}/></View>{s.refreshing?null:<Skeleton/>}</>
 :!a.configurationReady?<Skeleton/>:a.working?<><Section title={a.userCode?l('Authorize on GitHub','GitHub で認証'):a.signingOut?t('Signing out…'):t('Connecting…')}/>
 {a.userCode?<DeviceChallenge key={a.userCode} code={a.userCode}/>:<Skeleton/>}
 {!a.signingOut?<Pill title={t('Cancel GitHub operation')} press={s.cancelAccount}/>:null}</>
 :a.signedIn?<><Section title={l('Choose a repository','リポジトリを選択')}/>
 {s.error==='Connection canceled'?<><Copy>{t(s.error)}</Copy><Pill title={l('Reload list','一覧を再読み込み')} press={s.reloadAccount}/></>:s.error?<><Copy>{t(s.error)}</Copy>{current&&s.connectionIssue?<Pill title={l('Retry · ','再試行 · ')+current.name} press={()=>s.openRepository(current.identity)}/>:null}{s.connectionIssue?<><Pill title={t('Connection diagnostics')} press={()=>explain(!details)}/>{details?<ConnectionIssuePanel/>:null}</>:null}</>:null}
 <RepositoryList/><AccountPanel/></>:<>
 <Text accessibilityRole="header" style={{marginTop:22,fontWeight:'600',fontSize:24,color:c.fg}}>{l('Connect to GitHub','GitHub 接続')}</Text>
 <Copy muted size={14}>{t('Sign in with your GitHub App to open an authorized repository.')}</Copy>
 {input?<View style={{gap:8}}>
 <Copy size={13}>GitHub App Client ID</Copy>
 <Copy muted size={13}>{l('Enter only the public Client ID. Never enter a secret.','公開Client IDのみ入力してください。Client Secretは不要です。')}</Copy>
 <TextInput accessibilityLabel={t('GitHub App Client ID')} value={draft} onChangeText={v=>{set(v);warn(false)}} autoCapitalize="none" autoCorrect={false} maxLength={100} placeholder="Client ID" placeholderTextColor={c.muted} style={{color:c.fg,backgroundColor:c.fill,padding:14,borderRadius:10}} onSubmitEditing={submit}/>
 {invalid?<Copy muted size={13}>{t('Invalid GitHub App Client ID')}</Copy>:null}</View>:<QuietRow icon="settings" label={l('Change Client ID','Client ID を変更')} onPress={()=>editing(true)}/>}
 <Pill wide active title={l('Sign in to GitHub','GitHub でログイン')} press={submit}/>
 <QuietRow label={l('How to create a GitHub App','GitHub App の作成手順')} icon="document" onPress={()=>expand(!help)}/>
 {help?<View style={{gap:10}}>
   <Copy size={14}>{l('1. Create an app under GitHub → Settings → Developer settings → GitHub Apps → New GitHub App.','1. GitHubの Settings → Developer settings → GitHub Apps → New GitHub App でアプリを作成します。')}</Copy>
   <Copy size={14}>{l('2. Enable Device Flow. Allow only read access to Contents and Metadata.','2. Device Flowを有効にし、ContentsとMetadataに読み取り権限だけを付けます。')}</Copy>
   <Copy size={14}>{l('3. Use Install App to select your repository. Copy the public Client ID from General and sign in here.','3. Install Appで対象リポジトリを選びます。Generalの公開Client IDをコピーし、この画面でログインします。')}</Copy>
 </View>:null}
 <Copy muted size={12}>{t('Preview authentication. Use a test account and repositories until device checks pass.')}</Copy>
 {a.error?<Action label={t('Sign out of GitHub on this device')} onPress={s.logout}/>:null}</>}
 {a.error?<Copy muted size={13}>{t(a.error)}</Copy>:null}
 {s.ready&&!s.busy&&!a.working?<LegacyCleanup/>:null}
 </>;
}
function issues(b:Brain){
 return b.unavailableHome||b.unavailableRedirects||b.taxonomy.incomplete||b.taxonomy.missingFilters.size||b.entryPoints?.some(e=>e.unavailable);
}
function NavigationIssues({b}:{b:Brain}){
 const l=useLabel();
 if(!issues(b))return null;
 return <View style={{gap:6}}><Section title={l('Unavailable links','開けないリンク')}/>
 {[[l('Unavailable home links','ホームの参照切れ'),b.unavailableHome],[l('Broken redirects','転送先の参照切れ'),b.unavailableRedirects],[l('Items with missing categories','所属カテゴリが見つからない項目'),b.taxonomy.missingAssignments.size],[l('Categories with missing parents','親が見つからないカテゴリ'),b.taxonomy.missingParents.size],[l('Collections with missing filters','絞り込み先が見つからない一覧'),b.taxonomy.missingFilters.size]].map(([title,n])=>n?<Copy key={title} muted>{title} · {n}</Copy>:null)}
 {b.entryPoints?.map(e=>e.unavailable?<Copy key={e.id} muted>{e.label} · {e.unavailable==='target'?l('Destination unavailable','参照先がありません'):e.unavailable==='view'?l('View unavailable','表示がありません'):l('Projection unavailable','集計がありません')}</Copy>:null)}
 </View>
}
function LegacyCleanup(){
 const {t}=useLanguage();
 const [status,setStatus]=useState<'hidden'|'available'|'confirm'|'busy'|'failed'>('hidden');
 useEffect(()=>{
  let live=true;
  void hasLegacyCopies().then(found=>{if(live&&found)setStatus('available');},()=>{if(live)setStatus('failed');});
  return()=>{live=false;};
 },[]);
 if(status==='hidden')return null;
 if(status==='busy')return <Copy muted>{t('Clearing saved data…')}</Copy>;
 if(status==='confirm')return <>
  <Copy muted>{t('Remove old registrations and offline copies from this device? GitHub data is unchanged.')}</Copy>
  <Action label={t('Confirm removal')} onPress={()=>{
   setStatus('busy');
   void deleteLegacyCopies().then(()=>setStatus('hidden'),()=>setStatus('failed'));
  }}/>
  <Action label={t('Cancel')} onPress={()=>setStatus('available')}/>
 </>;
 return <>
  {status==='failed'?<Copy muted>{t('Could not verify or remove old data. Retry cleanup.')}</Copy>:null}
  <Action label={t('Remove old registrations and offline copies')} onPress={()=>setStatus('confirm')}/>
 </>;
}

function QuickBrowse({b}:{b:Brain}){
 const c=useColors(),{t}=useLanguage(),l=useLabel(),[show,set]=useState(false),[q,change]=useState('');
 const items=show?(q.trim()?search(b,q):active(b)):[];
 const buttons=[
  ...(b.taxonomy.enabled?[{icon:'layers' as const,label:t('Browse categories'),short:l('Categories','カテゴリ'),press:()=>router.push('/categories')}]:[]),
  {icon:'folder' as const,label:t('Browse files'),short:t('Files'),press:()=>router.push('/explore')},
  {icon:'grid' as const,label:l('All items','すべての項目'),short:l('All','すべて'),press:()=>set(!show)}
 ];
 return <>
  <View style={{flexDirection:'row',gap:10}}>
   {buttons.map(d=><Pressable key={d.icon} accessibilityRole="button" accessibilityLabel={d.label} onPress={d.press}
    style={{flex:1,padding:10,minHeight:67,gap:7,borderRadius:12,alignItems:'center',backgroundColor:c.fill}}>
    <Glyph name={d.icon} size={22} color={c.fg}/><Text style={{fontSize:13,color:c.fg}}>{d.short}</Text>
   </Pressable>)}
  </View>
  {show?<><Input label={t('Search knowledge')} value={q} change={change}/><Objects items={items}/></>:null}
 </>;
}
function PreviewTabs({tabs}:{tabs:Tab[]}){
 const c=useColors(),{t}=useLanguage();
 return <View style={{flexDirection:'row',paddingVertical:12,backgroundColor:c.fill,borderRadius:12}}>
  {[{icon:'home' as const,label:t('Home')},...tabs,{icon:'more' as const,label:t('More')}].map((x,i)=>
   <View key={i} style={{flex:1,alignItems:'center',gap:6}}><Glyph name={x.icon} color={c.fg} size={20}/>
    <Text numberOfLines={1} style={{fontSize:11,color:c.fg}}>{x.label}</Text></View>)}
 </View>;
}
function RepositoryRevision({snapshot}:{snapshot:SnapshotStatus}){
 const c=useColors(),l=useLabel(),{t,language}=useLanguage();
 const [expanded,setExpanded]=useState(false);
 const short=snapshot.commit.slice(0,12);
 return <View style={{gap:4,marginTop:4}}>
  <View style={{...row,flexWrap:'wrap',justifyContent:'space-between'}}>
   <Copy muted size={13}>{l('Default branch','デフォルトブランチ')}</Copy>
   <Text selectable style={{color:c.fg,fontSize:14,fontWeight:'500'}}>{snapshot.defaultBranch??'—'}</Text>
  </View>
  <Pressable accessibilityRole="button" accessibilityState={{expanded}}
   accessibilityLabel={'Commit SHA · '+short}
   accessibilityHint={expanded?l('Hide full SHA','SHAの全文を閉じます'):l('Show full SHA','SHAの全文を表示します')}
   onPress={()=>setExpanded(v=>!v)} style={{...row,flexWrap:'wrap',alignContent:'center',justifyContent:'space-between',minHeight:44}}>
   <Text style={{color:c.muted,fontSize:13}}>Commit SHA</Text>
   <View style={row}>
    <Text style={{color:c.fg,fontFamily:Platform.OS==='ios'?'Menlo':'monospace',fontSize:14}}>{short}</Text>
    <Glyph name={expanded?'down':'chevron'} size={16} color={c.muted}/>
   </View>
  </Pressable>
  {expanded?<>
   <Text selectable style={{color:c.fg,fontSize:13,fontFamily:Platform.OS==='ios'?'Menlo':'monospace'}}>{snapshot.commit}</Text>
   <Copy muted size={12}>{t('Opened on this device: ')}{new Date(snapshot.openedAt).toLocaleString(language==='ja'?'ja-JP':'en-US',{dateStyle:'short',timeStyle:'short'})}</Copy>
  </>:null}
 </View>;
}
function SourceSettings({top=false}:{top?:boolean}){const l=useLabel();
 const {t}=useLanguage(),s=useLibrary(),c=useColors(),[reset,setReset]=useState(false);
 const selected=s.library?.repository;
 return <>
  {!top?<><LanguageSettings/><DiagnosticsPanel/></>:null}
  {top||!s.library?.brain?<>
  <View style={{backgroundColor:c.fill,padding:16,borderRadius:12,gap:5}}>
   <Text style={{color:c.fg,fontSize:18,fontWeight:'500'}}>{s.library?.brain?.title??s.library?.source.label??t("No library selected")}</Text>
   {selected? (s.library?.brain?<Copy muted size={12}>{selected.name}</Copy>:null)
    :<Copy muted size={12}>{t(s.library?"Offline sample":"No active source")}</Copy>}
   {selected&&s.library?.snapshot?<RepositoryRevision key={s.library.source.key} snapshot={s.library.snapshot}/>:null}
  </View>
   {selected&&s.busy&&s.refreshing?<View style={row}><Copy>{l('Syncing…','同期中…')}</Copy><Pill title={t('Cancel')} press={s.cancel}/></View>:null}
 {selected&&s.refreshResult?<Copy muted size={13}>{({
 current:l('Already up to date','最新の状態です'),updated:l('Synced. Positions kept for unchanged indexed texts.','同期しました。変更のない索引付き作品の読書位置を引き継ぎました。'),
 failed:l('Sync failed. Previous content is still open.','同期できませんでした。前の内容を表示しています。'),
 canceled:l('Sync canceled','同期をキャンセルしました')
 })[s.refreshResult]}</Copy>:null}
 {s.ready&&!s.busy&&selected?<Action label="Sync" onPress={()=>s.openRepository(selected.identity)}/>:null}
  </>:null}
  {top?null:s.ready&&!s.busy?<>
   {s.accountAvailable?<><AccountPanel/><LegacyCleanup/></>:<>
    <View>
     <QuietRow label={t("Open sample library")} icon="book" onPress={s.demo}/>
     <QuietRow label={t("Open engineering sample")} icon="folder" onPress={s.engineering}/>
    </View>
    {s.storageWarning?<Copy muted size={12}>{t(s.storageWarning)}</Copy>:null}
    {reset?<>
     <Action label={t("Confirm reset connections")} onPress={()=>{s.resetSources();setReset(false);}}/>
     <Action label={t("Cancel reset")} onPress={()=>setReset(false)}/>
    </>:<Action label={t("Reset connections")} onPress={()=>setReset(true)}/>}
   </>}
  </>:<Copy muted size={12}>{s.ready?t("Connecting…"):t("Loading library…")}</Copy>}
 </>;
}
function BodySearchPanel({b,q}:{b:Brain;q:string}){
 const {t}=useLanguage(),[run,setRun]=useState(0),[result,setResult]=useState<Awaited<ReturnType<typeof bodySearch>>>(),[error,setError]=useState(false),[busy,setBusy]=useState(false);
 useEffect(()=>{if(!run)return;const c=new AbortController();void bodySearch(b,q,c.signal).then(v=>{if(!c.signal.aborted){setResult(v);setBusy(false);}},()=>{if(!c.signal.aborted){setError(true);setBusy(false);}});return()=>c.abort();},[b,q,run]);
 if(b.source.sessionOnly)return <Copy muted size={12}>{t('Body search is not enabled for GitHub repositories.')}</Copy>;
 return <><Action label={t('Search downloaded text')} onPress={()=>{setError(false);setResult(undefined);setBusy(true);setRun(v=>v+1);}}/>{busy?<Copy muted>{t('Searching text…')}</Copy>:null}{error?<Copy muted>{t('Body search unavailable.')}</Copy>:null}{result?<><SectionTitle detail={result.checked+' / '+result.total}>{t('Body search results')}</SectionTitle>{result.partial?<Copy muted size={12}>{t('Partial text coverage. Unopened, unavailable or oversized files may not be searched.')}</Copy>:null}<Objects items={result.items}/></>:null}</>;
}
function HomeCollections({b,items}:{b:Brain;items:Obj[]}){const {t}=useLanguage(),[expanded,setExpanded]=useState(false);const byId=new Map(items.map(o=>[o.id,o])),featured=[...new Set([...(b.entryPoints??[]).flatMap(e=>e.unavailable?[]:[canonical(b,e.target)?.id??e.target]),...b.home])].flatMap(id=>{const o=byId.get(id);return o?[o]:[];}),seen=new Set(featured.map(o=>o.id)),other=items.filter(o=>!seen.has(o.id));return <View style={{gap:10}}><SectionTitle detail={String(items.length)}>{t('Collections')}</SectionTitle>{featured.length?<><Copy muted size={12}>{t('Featured collections')}</Copy><Objects items={featured} compact/></>:null}{other.length?<><Copy muted size={12}>{t('Other collections')}</Copy><Objects items={expanded?other:other.slice(0,6)} compact/>{other.length>6?<Action label={expanded?t('Show fewer collections'):t('Show all collections')+' ('+other.length+')'} onPress={()=>setExpanded(v=>!v)}/>:null}</>:null}</View>;}
export function Home({b,onMore,sections}:{b:Brain;onMore:()=>void;sections:HomeSection[]}){const {t}=useLanguage();const c=useColors(),s=useLibrary(),l=useLabel(),[picker,show]=useState(false);const {objects,recent,collections,stats}=useMemo(()=>{
   const objects=active(b),recent:Obj[]=[],collections:Obj[]=[];
   let works=0,projects=0,knowledge=0;
   const times:number[]=[];
   for(const o of objects){
     if(o.type==='collection'||o.type==='page'){collections.push(o);continue;}
     if(o.type==='work')works++;else if(o.type==='project')projects++;else knowledge++;
     const stamp=Date.parse(String(o.raw.updated_at));
     const at=recent.findIndex((x,i)=>newestFirst(stamp,times[i],o,x)<0);
     if(at<0&&recent.length===4)continue;
     const pos=at<0?recent.length:at;
     recent.splice(pos,0,o);times.splice(pos,0,stamp);
     if(recent.length>4){recent.pop();times.pop();}
   }
   const stats=[
     {n:knowledge,group:'Knowledge'},{n:works,group:'Works'},{n:projects,group:'Projects'},
   ] as const;
   return {objects,recent,collections,stats};
 },[b]);
 const changes=s.library?.brain===b?s.library.changes:undefined;
 return <Browse scope={b} items={objects} synced={changes?.ids}
  render={(results,_,record)=><Objects items={results} record={record} searchBrain={b}/>}
  body={q=><BodySearchPanel key={q} b={b} q={q}/>} home={select=><>
 <Pressable accessibilityRole="button" accessibilityLabel={t("Switch Brain")} onPress={()=>s.accountAvailable?show(true):onMore()} style={{flexDirection:'row',alignItems:'center',gap:10}}><View style={{flex:1,gap:3}}><Text style={{color:c.muted,fontSize:12}}>{t("Current Brain")}</Text><Text accessibilityRole="header" style={{color:c.fg,fontSize:25,fontWeight:'600',letterSpacing:-.6}} numberOfLines={2}>{b.title}</Text></View><View style={{padding:9,backgroundColor:c.fill,borderRadius:20}}><Glyph name="down" size={20} color={c.muted}/></View></Pressable>
 {picker?<Sheet title={l("Switch Brain","Brain を切り替え")} close={()=>show(false)}><RepositoryList compact/></Sheet>:null}
 {issues(b)?<Copy muted size={13}>{l('Some navigation links are unavailable. See More for details.','一部のリンクを開けません。詳しくは「その他」をご覧ください。')}</Copy>:null}
 {changes&&s.refreshResult==='updated'?<View style={row}>
   <View style={{flex:1}}><Copy muted size={13}>{l(
     'Synced · '+changes.added+' new · '+changes.updated+' updated',
     '同期完了 · 新着 '+changes.added+'件 · 更新 '+changes.updated+'件')}</Copy></View>
   {changes.ids.size?<Pill title={l('View changes','変更を見る')} press={()=>select('sync')}/>:null}
 </View>:null}
 {sections.map(id=><View key={id}>{id==='stats'?<View style={{flexDirection:'row',paddingVertical:10,borderBottomWidth:1,borderTopWidth:1,borderColor:c.line}}>{stats.map((x,i)=><Pressable accessibilityRole="button" accessibilityLabel={t(x.group)+' · '+x.n} onPress={()=>select(x.group)} key={x.group} style={{flex:1,gap:5,paddingLeft:i===0?0:14,borderLeftWidth:i===0?0:1,borderColor:c.line}}><Text style={{color:c.fg,fontSize:27,fontWeight:'500',fontVariant:['tabular-nums'],letterSpacing:-.8}}>{x.n}</Text><Copy muted size={12}>{t(x.group)}</Copy></Pressable>)}</View>:id==='recent'?<View style={{gap:4}}><View style={row}>
   <View style={{flex:1}}><SectionTitle>{t("Recent updates")}</SectionTitle></View>
   {objects.length-collections.length>4?<Pill title={l('View all','すべて見る')} label={l('View all updates','最近の更新をすべて見る')} press={()=>select('Recent updates')}/>:null}
 </View><Objects items={recent}/></View>:<HomeCollections b={b} items={collections}/>}</View>)}
 </>}/>;}
const sectionNames={stats:'Knowledge statistics',recent:'Recent updates',collections:'Collections'} as const;
function HomeEditor({sections,onSave,sessionOnly=false}:{sections:HomeSection[];sessionOnly?:boolean;onSave(next:HomeSection[]):Promise<void>}){
 const {t}=useLanguage(),l=useLabel();const [draft,setDraft]=useState(sections),[busy,setBusy]=useState(false),[error,setError]=useState(false);
 return <><Heading>{t("Edit home")}</Heading><Copy muted>{t("Search and Brain selection always stay visible.")}</Copy><Copy muted size={13}>{l("Preview","プレビュー")}　{draft.map(id=>t(sectionNames[id])).join("  /  ")}</Copy>{draft.map((id,i)=><View key={id} style={{gap:6}}><HomeDrag label={t(sectionNames[id])} drop={delta=>setDraft(v=>dropHome(v,i,delta))}/><View style={{flexDirection:'row',gap:6,flexWrap:'wrap'}}>{i>0?<Action label={t("Move up")} onPress={()=>setDraft(v=>moveHome(v,i,-1))}/>:null}{i+1<draft.length?<Action label={t("Move down")} onPress={()=>setDraft(v=>moveHome(v,i,1))}/>:null}<Action label={t("Hide section")} onPress={()=>setDraft(v=>v.filter(x=>x!==id))}/></View></View>)}{HOME_SECTIONS.filter(id=>!draft.includes(id)).map(id=><Action key={id} label={t("Show section: ")+t(sectionNames[id])} onPress={()=>setDraft(v=>[...v,id])}/>)}<Action label={t("Restore home defaults")} onPress={()=>setDraft(defaultHome())}/>{error?<Copy muted>{t("Could not save home preferences.")}</Copy>:null}<Copy muted size={12}>{t(sessionOnly?"Changes apply only while this Brain is open.":"Changes stay on this device.")}</Copy><Action label={busy?t("Saving…"):t(sessionOnly?"Apply for this session":"Save home")} onPress={()=>{if(busy)return;setBusy(true);setError(false);void onSave(draft).catch(()=>setError(true)).finally(()=>setBusy(false));}}/></>;
}
function Editor({b,tabs,onSave,replacing}:{replacing:boolean;b:Brain;tabs:Tab[];onSave(next:Tab[]):Promise<void>}){const {t}=useLanguage();const c=useColors(),[draft,setDraft]=useState(tabs),[adding,setAdding]=useState(replacing),[filter,setFilter]=useState(''),[busy,setBusy]=useState(false),[error,setError]=useState('');
 const l=useLabel();
 const add=(t:Tab)=>{if(draft.length<3&&!draft.some(x=>tabId(x)===tabId(t))){setDraft(a=>[...a,t]);setAdding(false);}};
 const move=(i:number,d:number)=>setDraft(a=>{const n=[...a];[n[i],n[i+d]]=[n[i+d],n[i]];return n;});
 return <><Section title={t("Edit tabs")}/><PreviewTabs tabs={draft}/><Copy muted size={13}>{t("Home and More are fixed. Choose up to three entries.")}</Copy>{draft.map((tab,i)=><View key={tabId(tab)} style={{gap:8,borderBottomWidth:1,borderColor:c.line,paddingBottom:12}}><TextInput accessibilityLabel={t('Tab ')+(i+1)+t(' label')} value={tab.label} maxLength={16} onChangeText={label=>setDraft(a=>a.map((v,j)=>j===i?{...v,label}:v))} style={{color:c.fg,backgroundColor:c.fill,padding:10,borderRadius:6}}/><Copy muted size={12}>{resolveTab(b,tab)?tab.target+(tab.view?' / '+tab.view:''):t('Unavailable target')}</Copy><View style={{flexDirection:'row',flexWrap:'wrap',gap:6}}>{ICONS.map(icon=><Pressable accessibilityRole="button" accessibilityLabel={t(icon)+t(' icon')} accessibilityState={{selected:tab.icon===icon}} onPress={()=>setDraft(a=>a.map((v,j)=>j===i?{...v,icon}:v))} key={icon} style={{padding:8,backgroundColor:tab.icon===icon?c.fill:c.bg}}><Glyph name={icon} color={c.fg}/></Pressable>)}</View><View style={{flexDirection:'row',flexWrap:'wrap',gap:6}}>{i>0?<Action label="↑" onPress={()=>move(i,-1)}/>:null}{i<draft.length-1?<Action label="↓" onPress={()=>move(i,1)}/>:null}<Action label={t("Remove")} onPress={()=>setDraft(a=>a.filter((_,j)=>j!==i))}/></View></View>)}
 {draft.length<3?<Action label={adding?t("Cancel selection"):t("Add tab")} onPress={()=>setAdding(v=>!v)}/>:null}
 {adding&&draft.length<3?<><TextInput accessibilityLabel={t("Filter tab targets")} placeholder={t("Filter targets")} value={filter} onChangeText={setFilter} placeholderTextColor={c.muted} style={{color:c.fg,backgroundColor:c.fill,padding:12,borderRadius:8}}/><Copy muted size={12}>{t("Up to 100 matching targets. Filter to narrow results.")}</Copy></>:null}
 {adding&&draft.length<3?<Section title={l('Brain shortcuts','Brain のショートカット')}/>:null}
 {adding&&draft.length<3?(b.entryPoints??[]).filter(e=>!e.unavailable&&e.label.toLowerCase().includes(filter.trim().toLowerCase())&&!draft.some(x=>x.entry===e.id)).slice(0,100).map(e=><Action key={'entry:'+e.id} label={e.label} onPress={()=>add(entryTab(b,e))}/>):null}
 {adding&&draft.length<3?<Section title={l('Categories and content','カテゴリとコンテンツ')}/>:null}
 {adding&&draft.length<3?[...b.taxonomy.ordered(b.taxonomy.categories.keys()).filter(o=>o.status==='active'),...active(b).filter(o=>!b.taxonomy.categories.has(o.id))].filter(o=>[o.title,o.id,...o.aliases].join(' ').normalize('NFKC').toLowerCase().includes(filter.normalize('NFKC').toLowerCase().trim())).slice(0,100).map(o=><View key={o.id} style={{gap:5}}><Action label={o.title} onPress={()=>add({target:o.id,label:o.title.slice(0,16),icon:o.type==='work'?'book':o.type==='collection'||b.taxonomy.categories.has(o.id)?'folder':'document'})}/>{o.type==='collection'?(()=>{try{return views(o).filter(v=>typeof v.id==='string').map(v=><Action key={String(v.id)} label={'  '+o.title+' · '+String(v.label??v.kind)} onPress={()=>add({target:o.id,view:String(v.id),label:String(v.label??o.title).slice(0,16),icon:v.kind==='bookshelf'?'book':v.kind.includes('chart')?'chart':'folder'})}/>);}catch{return null;}})():null}</View>):null}
 {error?<Copy muted>{t(error)}</Copy>:null}<Copy muted size={12}>{t(b.source.sessionOnly?"Changes apply only while this Brain is open.":"Changes stay on this device.")}</Copy><Action label={busy?t("Saving…"):t(b.source.sessionOnly?"Apply for this session":"Save tabs")} onPress={()=>{if(busy)return;if(!decodeTabs(JSON.stringify(draft))){setError('Enter a valid label for every tab.');return;}setBusy(true);setError('');onSave(draft).catch(()=>setError('Could not save tabs.')).finally(()=>setBusy(false));}}/></>;}
function TabHistoryPanel({b,tab}:{b:Brain;tab:string}){
 const {t}=useLanguage(),{ids,clear}=useTabHistory(tab),[expanded,setExpanded]=useState(false);
 const items=ids.flatMap(id=>{const o=canonical(b,id);return o?[o]:[];});
 if(!items.length)return null;
 return <View style={{gap:8}}><Action label={expanded?t('Hide tab history'):t('Tab history')} onPress={()=>setExpanded(v=>!v)}/>{expanded?<><Copy muted size={12}>{t('Recently opened in this tab · this session only')}</Copy><Objects items={items} compact/><Action label={t('Clear tab history')} onPress={()=>{clear();setExpanded(false);}}/></>:null}</View>;
}
function LibraryTabs({b}:{b:Brain}){const {t}=useLanguage(),l=useLabel(),[repair,replace]=useState<string>();
 const layout=useLibrary().library?.session?.layout;
 const c=useColors(),[tabs,setTabs]=useState<Tab[]>(()=>layout?.tabs(b)??defaultTabs(b)),[selected,setSelected]=useState('home'),[editing,setEditing]=useState(false),[editingHome,setEditingHome]=useState(false),[home,setHome]=useState<HomeSection[]>(()=>layout?.home()??defaultHome()),[homeReady,setHomeReady]=useState(!!b.source.sessionOnly),[homeWarning,setHomeWarning]=useState(''),[extra,setExtra]=useState<Tab>(),[ready,setReady]=useState(!!b.source.sessionOnly),[warning,setWarning]=useState('');const key=scope(b);
 async function savePins(next:Tab[]){if(b.source.sessionOnly)layout?.saveTabs(b,next);else await writeTabs(key,encodePins(b,next));setTabs(next);setEditing(false);replace(undefined);}
 useEffect(()=>{
   if(b.source.sessionOnly)return;
   let live=true;readTabs(key).then(raw=>{if(!live)return;const saved=readPins(b,raw);if(saved)setTabs(saved);else if(raw!==null&&raw!=='null')setWarning('Saved tabs are invalid; using defaults.');},()=>{if(live)setWarning('Could not load saved tabs.');}).finally(()=>{if(live)setReady(true);});return()=>{live=false;};},[key,b]);
 useEffect(()=>{
   if(b.source.sessionOnly)return;
   let live=true;readHome(key).then(raw=>{if(!live)return;const value=decodeHome(raw);if(value)setHome(value);else if(raw!==null)setHomeWarning('Saved home preferences are invalid; using defaults.');},()=>{if(live)setHomeWarning('Could not load home preferences.');}).finally(()=>{if(live)setHomeReady(true);});return()=>{live=false;};},[key,b.source.sessionOnly]);
 const [memory]=useState(()=>new Map<string,ViewMemory>());
 const slot=selected==='extra'&&extra?tabId(extra):selected;
 const view=useMemo(()=>memory.get(slot)??new Map<string,unknown>(),[memory,slot]);
 useEffect(()=>{memory.delete(slot);memory.set(slot,view);if(memory.size>16)memory.delete(memory.keys().next().value!);},[memory,slot,view]);
 const registerShelf=useShelfRegistration();
 useEffect(()=>{
  if(!registerShelf||!ready)return;
  const shelf=shelfDestination(b,tabs);
  if(!shelf)return;
  registerShelf({brain:b,select(){
   if(tabs.includes(shelf))setSelected(tabId(shelf));
   else {setExtra(shelf);setSelected('extra');}
   setEditing(false);
   setEditingHome(false);
   replace(undefined);
  }});
  return ()=>registerShelf();
 },[b,tabs,ready,registerShelf]);
 const [discard,askDiscard]=useState<string>();
 const [reading,setReading]=useState(false);
 const displayed=selected==='extra'?'more':selected;
 const leave=useCallback((id:string)=>{
   if(editing||editingHome){askDiscard(id);return;}
   setSelected(id);replace(undefined);
 },[editing,editingHome]);
 useFocusEffect(useCallback(()=>{
   if(reading||Platform.OS!=='android'||(!editing&&!editingHome&&selected!=='extra'))return;
   const sub=BackHandler.addEventListener('hardwareBackPress',()=>{leave('more');return true;});
   return ()=>sub.remove();
 },[editing,editingHome,selected,leave,reading]));
 const entries=[{id:'home',label:t('Home'),icon:'home' as const},...tabs.map(t=>({id:tabId(t),label:t.label,icon:t.icon})),{id:'more',label:t('More'),icon:'more' as const}];
 const chosen=selected==='extra'?extra:tabs.find(t=>tabId(t)===selected),target=chosen?resolveTab(b,chosen):null;
 return <SafeAreaView style={{flex:1,backgroundColor:c.bg}} edges={['top','bottom','left','right']}><SheetHost><ChapterRoute.Provider value={setReading}><HistoryOrigin.Provider value={selected}><TabMemory.Provider value={editing||editingHome?undefined:view}><Screen key={slot+(editing?'edit':editingHome?'setup':'')}>
 {!reading&&selected==='extra'?<View style={row}><Pill title={'‹ '+t('More')} press={()=>leave('more')}/><Text numberOfLines={2} style={{flex:1,color:c.fg,fontSize:16,fontWeight:'600'}}>{extra?.label}</Text></View>:null}
 {editing||editingHome?<Pill title={t('Cancel')} press={()=>leave('more')}/>:null}
 {discard?<Sheet title={l('Discard unsaved edits?','編集中の変更を破棄しますか？')} close={()=>askDiscard(undefined)}>
   <Pill wide active title={l('Keep editing','編集を続ける')} press={()=>askDiscard(undefined)}/>
   <Pill wide title={l('Discard edits','変更を破棄')} press={()=>{setEditing(false);setEditingHome(false);replace(undefined);setSelected(discard);askDiscard(undefined);}}/>
 </Sheet>:null}
 {selected==='home'?<Home b={b} sections={home} onMore={()=>setSelected('more')}/>:selected==='more'?editingHome?<HomeEditor sections={home} sessionOnly={!!b.source.sessionOnly} onSave={async next=>{if(b.source.sessionOnly)layout?.saveHome(next);else await writeHome(key,JSON.stringify(next));setHome(next);setHomeWarning('');setEditingHome(false);}}/>:editing?<Editor b={b} tabs={tabs.filter(x=>tabId(x)!==repair)} replacing={!!repair} onSave={savePins}/>:<><SourceSettings top/><QuickBrowse b={b}/><NavigationIssues b={b}/>{(b.entryPoints??[]).filter(e=>!e.unavailable&&!tabs.some(t=>t.entry===e.id&&resolveTab(b,t))).map(e=><Action key={e.id} label={e.label} onPress={()=>{setExtra(entryTab(b,e));setSelected('extra');}}/>)}{ready?<><Section title={t("Navigation")}/>{process.env.EXPO_PUBLIC_NAIKAN_TAB_STACKS==='1'&&!b.source.sessionOnly?<Action label={t('Independent tab preview')} onPress={()=>router.push('/workspace/home')}/>:null}{homeReady?<QuietRow label={t("Edit home")} icon="grid" onPress={()=>setEditingHome(true)}/>:null}{homeWarning?<Copy muted>{t(homeWarning)}</Copy>:null}{b.source.sessionOnly?<Copy muted size={12}>{t("Tab preferences are session-only.")}</Copy>:null}<QuietRow label={t("Edit tabs")} icon="grid" onPress={()=>setEditing(true)}/><QuietRow label={t("Use Brain defaults")} icon="refresh" onPress={()=>{const next=defaultTabs(b);if(b.source.sessionOnly)layout?.saveTabs(b,null);(b.source.sessionOnly?Promise.resolve():writeTabs(key,'null')).then(()=>{setTabs(next);setWarning('');},()=>setWarning('Could not reset tabs.'));}}/></>:<Copy muted>{t("Loading preferences…")}</Copy>}{warning?<Copy muted>{t(warning)}</Copy>:null}<ReadingOptions settings/><SourceSettings/></>:target?<ViewBoundary key={selected}>{target.object.status!=='active'?<Copy muted size={12}>{target.object.status}</Copy>:null}{target.projection?<ViewPanel b={b} o={target.object} index={-1} projectionId={target.projection}/>:target.index===undefined?<ObjectDetail b={b} o={target.object}/>:<ViewPanel b={b} o={target.object} index={target.index}/>}</ViewBoundary>:<><Copy muted>{t("This tab is unavailable. Its target may have been removed.")}</Copy><Pill title={l('Choose a new destination','リンク先を選び直す')} press={()=>{replace(selected);setSelected('more');setEditing(true);}}/>
  <Pill title={l('Remove tab','タブから外す')} press={()=>{void savePins(tabs.filter(x=>tabId(x)!==selected)).then(()=>setSelected('home'),()=>setWarning('Could not save tabs.'));}}/>
  {warning?<Copy muted>{t(warning)}</Copy>:null}</>}{!reading&&!editing&&!editingHome?<TabHistoryPanel key={selected} b={b} tab={selected}/>:null}</Screen></TabMemory.Provider></HistoryOrigin.Provider></ChapterRoute.Provider>{!reading?<View testID="brain-tab-bar" accessibilityRole="tablist" style={{flexDirection:'row',flexShrink:0,borderTopWidth:1,borderColor:c.line,backgroundColor:c.bg,paddingTop:5,paddingBottom:5}}>{entries.map(t=><Pressable key={t.id} accessibilityRole="tab" aria-selected={displayed===t.id} accessibilityState={{selected:displayed===t.id}} testID={'brain-tab-'+t.id} accessibilityLabel={t.label} onPress={()=>leave(t.id)} style={{flex:1,alignItems:'center',justifyContent:'center',gap:3,minHeight:54,paddingHorizontal:2}}><View style={{paddingHorizontal:14,paddingVertical:5,borderRadius:18,backgroundColor:displayed===t.id?c.fill:c.bg}}><Glyph name={t.icon} color={displayed===t.id?c.fg:c.muted} size={23}/></View><Text numberOfLines={1} style={{color:displayed===t.id?c.fg:c.muted,fontSize:11,fontWeight:displayed===t.id?'600':'400'}}>{t.label}</Text></Pressable>)}</View>:null}</SheetHost></SafeAreaView>;
}
export function Navigation(){const {t}=useLanguage();const s=useLibrary(),c=useColors(),b=s.library?.brain;if(s.accountAvailable&&(!s.account.signedIn||!s.library)){return <SafeAreaView style={{flex:1,backgroundColor:c.bg}}><Screen><Connect key={s.account.clientId??''}/></Screen></SafeAreaView>;}return b?<LibraryTabs key={scope(b)+':'+b.source.key} b={b}/>:<SafeAreaView style={{flex:1,backgroundColor:c.bg}}><Screen>{s.busy?<><Skeleton/>{s.ready?<Action label={t("Cancel")} onPress={s.cancel}/>:null}</>:null}{s.error?<Copy muted>{t(s.error)}</Copy>:null}{s.library?<><Heading>{s.library.source.label}</Heading><Action label={t("Browse files")} onPress={()=>router.push('/explore')}/></>:null}<SourceSettings/></Screen></SafeAreaView>;}
