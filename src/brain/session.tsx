import {sessionLayout} from './session-layout';
import {syncedContent} from './updates';
import {createContext,useCallback,useContext,useEffect,useRef,useState,type ReactNode} from 'react';
import {AppState} from 'react-native';
import {androidPrivacy,privacyBridge} from './privacy-platform';
import {armOpening,watchPrivacyLease,type PrivacyLease} from './privacy-core';
import {bindPrivateReading,transferPositions} from './private-reading-session';
import {snapshotStatus,type SnapshotStatus} from './snapshot-status';
import {showcaseSource} from './showcase';
import {openBrain,type Brain,type Source} from './model';
import {AccountSession,accountAvailable,type AccountView} from './account-session';
import {pendingConnection,openingFailureMessage,type ConnectionIssue,type ConnectionStage} from './connection-error';
import {normalizeClientId} from './client-id';
import {repositorySource} from './repository-source';
import {AccessRemoved,type AuthorizedRepository} from './account-core';
import {clearIndexCache} from './index-cache';
import {readSources,writeSources} from './source-storage';

type Sample='sample'|'engineering';
type Library={source:Source;brain:Brain|null;snapshot?:SnapshotStatus;repository?:AuthorizedRepository;changes?:ReturnType<typeof syncedContent>;session?:{layout:ReturnType<typeof sessionLayout>;expiresAt:number;lease?:PrivacyLease;close():void}};
type State={
 refreshResult?:'current'|'updated'|'failed'|'canceled';privacy?:PrivacyLease;account:AccountView;accountEnabled:boolean;accountAvailable:boolean;
 configureAccount(value:string):void;login(id?:string):void;connecting?:string;opening?:ConnectionStage;refreshing:boolean;reloadAccount():void;cancelAccount():void;logout():void;
 externalMetadata(identity:string,signal:AbortSignal):Promise<Source>;
 openRepository(identity:string):void;library?:Library;busy:boolean;error?:string;connectionIssue?:ConnectionIssue;
 ready:boolean;storageWarning?:string;resetSources():void;demo():void;engineering():void;cancel():void;
};
const Context=createContext<State|null>(null);
export function LibraryProvider({children}:{children:ReactNode}){
 const [library,setLibrary]=useState<Library>(),[busy,setBusy]=useState<boolean>(!accountAvailable),[error,setError]=useState<string>(),[storageWarning,setStorageWarning]=useState<string>(),[ready,setReady]=useState<boolean>(accountAvailable);
 const [privacy,setPrivacy]=useState<PrivacyLease>();
 const [connecting,setConnecting]=useState<string>();
 const [opening,setOpening]=useState<ConnectionStage>(),[refreshing,setRefreshing]=useState(false);
 const [connectionIssue,setConnectionIssue]=useState<ConnectionIssue>();
 const [account,setAccount]=useState<AccountView>({signedIn:false,working:false,repositories:[]});const accountRef=useRef<AccountSession|null>(null);
 useEffect(()=>{if(!accountAvailable)return;const a=new AccountSession(setAccount);accountRef.current=a;void a.restore();return()=>{a.dispose();accountRef.current=null;};},[]);
 const [refreshResult,result]=useState<State['refreshResult']>();
 const staging=useRef<AbortController|null>(null);
 const transport=useRef<AbortController|null>(null);
 const ref=useRef<AbortController|null>(null),readyRef=useRef(false);
 // Only the bundled Web preview remembers which sample to open.
 const load=useCallback(async(selection:Sample,persist=true)=>{
  if(accountAvailable)return;
  ref.current?.abort();const c=new AbortController();ref.current=c;setBusy(true);setError(undefined);setLibrary(undefined);
  try{
   const source=showcaseSource(selection==='engineering'),brain=await openBrain(source);
   if(c.signal.aborted)return;
   if(brain)brain.onInvalid=()=>{if(!c.signal.aborted){setLibrary(undefined);setError('Index does not match canonical data. Refresh the library.');c.abort();}};
   setLibrary({source,brain,snapshot:snapshotStatus(source,Date.now())});
   if(persist){
    try{await writeSources(selection);if(!c.signal.aborted)setStorageWarning(undefined);}
    catch{if(!c.signal.aborted)setStorageWarning('Could not save sample selection.');}
   }
  }catch(e){if(!c.signal.aborted)setError(e instanceof Error?e.message:'Unable to open library');}
  finally{if(!c.signal.aborted)setBusy(false);}
 },[]);
 useEffect(()=>{
  let live=true;
  if(accountAvailable)readyRef.current=true;
  else void readSources().catch(()=>null).then(raw=>{
   if(!live)return;
   readyRef.current=true;setReady(true);
   void load(raw==='engineering'?'engineering':'sample',false);
  });
  return()=>{live=false;readyRef.current=false;ref.current?.abort();};
 },[load]);
 async function refresh(old:Library,repo:AuthorizedRepository,owner:AbortController){
  const session=old.session,accountSession=accountRef.current;
  if(!session||!accountSession||owner.signal.aborted||staging.current)return;
  const c=new AbortController();
  staging.current=c;setBusy(true);setRefreshing(true);result(undefined);
  const abort=()=>c.abort();
  owner.signal.addEventListener('abort',abort,{once:true});
  const gate=pendingConnection(()=>{if(!c.signal.aborted)session.close();});
  try{
   const token=await accountSession.verifyOpen(repo,c.signal);
   if(c.signal.aborted)return;
   const source=await repositorySource(repo,token,c.signal,session.expiresAt,gate.close);
   gate.check();
   if(c.signal.aborted)return;
   if(source.key===old.source.key){
    // A repository can switch default branches without moving the commit.
    // Keep the live transport, open time and reading session.
    if(old.snapshot && old.snapshot.defaultBranch!==source.defaultBranch)
     setLibrary({...old,snapshot:snapshotStatus(source,old.snapshot.openedAt)});
    result('current');return;
   }
   const brain=await openBrain(source);
   gate.check();
   if(c.signal.aborted)return;
   if(Date.now()>=session.expiresAt)throw new AccessRemoved();
   if(old.brain&&(!brain||old.brain.id!==brain.id))throw Error('Brain changed');
   if(brain){
    bindPrivateReading(brain,c.signal);
    if(old.brain)transferPositions(old.brain,brain);
    brain.onInvalid=()=>{if(!c.signal.aborted)session.close();};
   }
   gate.publish();
   const previous=transport.current;
   transport.current=c;
   setLibrary({...old,source,brain,changes:syncedContent(old.brain,brain),snapshot:snapshotStatus(source,Date.now())});
   previous?.abort();
   result('updated');
  }catch(e){
   if(c.signal.aborted)return;
   const issue=gate.failure(e,'repository');
   if(e instanceof AccessRemoved||openingFailureMessage(issue)==='Unable to open authorized Brain. Check GitHub access.'||issue.reason==='Unexpected GitHub response URL')session.close();
   else result('failed');
  }finally{
   if(transport.current!==c)c.abort();
   owner.signal.removeEventListener('abort',abort);
   if(staging.current===c){staging.current=null;setRefreshing(false);setBusy(false);}
  }
 }
 function closeLibrary(){
  ref.current?.abort();setLibrary(undefined);setBusy(false);setError(undefined);setConnectionIssue(undefined);clearIndexCache();
 }
 function cancelConnection(request:AbortController|null){
  if(!readyRef.current||request!==ref.current||request?.signal.aborted)return;
  closeLibrary();setError('Connection canceled');
 }
 // Both visibilities use the App user token and a fresh installation membership
 // check. GitHub's public API visibility is not an authorization shortcut.
 async function openRepository(identity:string){
  if(!readyRef.current||!accountRef.current||!account.signedIn||account.working||busy||!account.repositories.some(r=>r.identity===identity))return;
  if(library?.repository?.identity===identity&&library.session&&ref.current)
    return refresh(library,library.repository,ref.current);
  ref.current?.abort();const c=new AbortController();ref.current=c;setLibrary(undefined);setError(undefined);setConnectionIssue(undefined);setBusy(true);result(undefined);
  const stream=new AbortController();transport.current=stream;
  c.signal.addEventListener('abort',()=>{transport.current?.abort();staging.current?.abort();staging.current=null;},{once:true});
  setConnecting(identity);setRefreshing(library?.repository?.identity===identity);setOpening('authorization');
  let stage:ConnectionStage='authorization';
  const gate=pendingConnection(issue=>{if(!c.signal.aborted){setLibrary(undefined);setBusy(false);clearIndexCache();setError('GitHub connection closed. Select an authorized repository again.');setConnectionIssue(issue);c.abort();}});
  try{
   const {repo,token,expiresAt}=await accountRef.current.authorize(identity,c.signal);if(c.signal.aborted)return;
   const lease=androidPrivacy?armOpening(privacyBridge(),c.signal,expiresAt,()=>cancelConnection(c)):undefined;
   if(lease){
    setPrivacy(lease);
    await lease.id;
    if(c.signal.aborted)return;
   }
   stage='repository';setOpening(stage);
   const source=await repositorySource(repo,token,stream.signal,expiresAt,failure=>{if(transport.current===stream&&!c.signal.aborted)gate.close(failure);});
   if(c.signal.aborted)return;gate.check();stage='brain';setOpening(stage);
   const brain=await openBrain(source);if(c.signal.aborted)return;gate.check();
   if(brain)brain.onInvalid=()=>{if(!stream.signal.aborted){setLibrary(undefined);setError('Index does not match canonical data. Reopen the repository.');setConnectionIssue({stage:'brain',reason:'Indexed metadata does not match canonical object'});c.abort();setBusy(false);}};
   gate.publish();
   if(brain)bindPrivateReading(brain,stream.signal);
   setLibrary({source,brain,repository:repo,session:{layout:sessionLayout(c.signal),expiresAt,lease,close:gate.close},snapshot:snapshotStatus(source,Date.now())});
  }catch(e){if(!c.signal.aborted){const issue=gate.failure(e,stage);setError(openingFailureMessage(issue));setConnectionIssue(issue);c.abort();setBusy(false);}}finally{if(!c.signal.aborted)setBusy(false);}
 }
 // githubSource closes on expiry and denied reads. Resume needs no GitHub
 // requests, even when timers were suspended while the app was inactive.
 useEffect(()=>{
  if(!library?.session)return;
  const {expiresAt,lease,close}=library.session;
  if(lease){
   try{return watchPrivacyLease(privacyBridge(),lease,close);}
   catch{close();return;}
  }
  const checkExpiry=()=>{if(Date.now()>=expiresAt)close();};
  const sub=AppState.addEventListener('change',state=>{if(state==='active')checkExpiry();});
  checkExpiry();
  return()=>sub.remove();
 },[library]);
 function choose(sample:Sample){if(readyRef.current&&!accountAvailable)void load(sample);}
 function resetSources(){if(!accountAvailable){clearIndexCache();choose('sample');}}
 function configureAccount(value:string){
  if(!accountAvailable||!account.configurationReady||account.working||busy)return;
  let id:string;try{id=value.trim()?normalizeClientId(value):'';}catch{void accountRef.current?.configure(value);return;}
  if(id===account.clientId&&!account.configurationBlocked&&id)return;
  closeLibrary();
  void accountRef.current?.configure(id);
 }
 return <Context.Provider value={{
  privacy,account,accountAvailable,accountEnabled:!!account.clientId&&!account.configurationBlocked,configureAccount,
  connecting,opening,refreshing,refreshResult,login:id=>{if(!busy&&!account.signedIn){if(id===undefined)void accountRef.current?.login();else void accountRef.current?.signInWithClient(id);}},
  reloadAccount:()=>{closeLibrary();void accountRef.current?.reload();},
  cancelAccount:()=>accountRef.current?.cancel(),
  logout:()=>{closeLibrary();void accountRef.current?.logout();},
  async externalMetadata(identity,signal){
    const owner=transport.current,auth=accountRef.current,expires=library?.session?.expiresAt;
    const repo=account.repositories.find(r=>r.identity===identity);
    if(!owner||owner.signal.aborted||!auth||!expires||!repo||repo.identity===library?.repository?.identity||signal.aborted||busy)
      throw Error('Unavailable repository');
    const stream=new AbortController(),cancel=()=>stream.abort();
    owner.signal.addEventListener('abort',cancel,{once:true});
    signal.addEventListener('abort',cancel,{once:true});
    stream.signal.addEventListener('abort',()=>{
      owner.signal.removeEventListener('abort',cancel);signal.removeEventListener('abort',cancel);
    },{once:true});
    try{
      const token=await auth.verifyOpen(repo,stream.signal);
      return await repositorySource(repo,token,stream.signal,expires,cancel);
    }catch{cancel();throw Error('Unavailable repository');}
  },
  openRepository:identity=>{void openRepository(identity);},
  library,busy,error,connectionIssue,ready,storageWarning,resetSources,
  demo:()=>choose('sample'),engineering:()=>choose('engineering'),
  cancel:()=>{
   if(staging.current){staging.current.abort();staging.current=null;result('canceled');setRefreshing(false);setBusy(false);}
   else cancelConnection(ref.current);
  }
 }}>{children}</Context.Provider>;
}
export function useLibrary(){const s=useContext(Context);if(!s)throw Error('Library provider missing');return s;}
