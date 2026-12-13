import {createContext,useCallback,useContext,useEffect,useRef,useState,type ReactNode} from 'react';
import {offlineAvailable,offlineStore} from './offline-store';
import {updatePublicSnapshot,loadPublicSnapshot} from './offline-snapshot';
import {snapshotStatus,type SnapshotStatus} from './snapshot-status';
import {showcaseSource} from './showcase';
import {openBrain,type Brain,type Source} from './model';
import {publicAvailable,publicSource} from './public-source';
import {AccountSession,accountAvailable,type AccountView} from './account-session';
import {normalizeClientId} from './client-id';
import {privateSource} from './private-source';
import {publicBlobCache} from './blob-cache';
import {clearIndexCache} from './index-cache';
import {emptyRegistry,decodeRegistry,encodeRegistry,repositoryName,registerRepository,removeRepository,checkRepositoryIdentity,MAX_SOURCES,type Registry,type Selection} from './source-registry';
import {readSources,writeSources} from './source-storage';
type Library={source:Source;brain:Brain|null;snapshot?:SnapshotStatus;offline?:{commit:string;capturedAt:number}};
type State={account:AccountView;accountEnabled:boolean;accountAvailable:boolean;configureAccount(value:string):void;login():void;reloadAccount():void;cancelAccount():void;logout():void;openPrivate(identity:string):void;library?:Library;busy:boolean;error?:string;registry:Registry;storageWarning?:string;ready:boolean;connect(name:string):void;openSaved(identity:string):void;removeSaved(identity:string):void;resetSources():void;refreshWithoutCache():void;saveOffline():void;openOffline(identity:string):void;clearOffline():void;removeOffline(identity:string):void;offlineNotice?:string;retrySaving():void;demo():void;engineering():void;cancel():void};
const Context=createContext<State|null>(null);
export function LibraryProvider({children}:{children:ReactNode}){
 const [library,setLibrary]=useState<Library>(),[busy,setBusy]=useState(true),[error,setError]=useState<string>(),[registry,setRegistry]=useState<Registry>(emptyRegistry),[storageWarning,setStorageWarning]=useState<string>(),[ready,setReady]=useState(false);
 const [offlineNotice,setOfflineNotice]=useState<string>();const offlineJob=useRef<AbortController|null>(null),offlineDeleting=useRef(0);
 const [account,setAccount]=useState<AccountView>({signedIn:false,working:false,repositories:[]});const accountRef=useRef<AccountSession|null>(null);
 useEffect(()=>{if(!accountAvailable)return;const a=new AccountSession(setAccount);accountRef.current=a;void a.restore();return()=>{a.dispose();accountRef.current=null;};},[]);
 const ref=useRef<AbortController|null>(null),saved=useRef<Registry>(emptyRegistry()),readyRef=useRef(false),mounted=useRef(false),writeQueue=useRef(Promise.resolve()),writeGeneration=useRef(0),blocked=useRef(false);
 const save=useCallback((next:Registry,reset=false)=>{
  const json=encodeRegistry(next);saved.current=next;setRegistry(next);
  if(blocked.current&&!reset){setStorageWarning('Saved Brain list is unreadable. Reset connections before saving changes.');return;}
  if(reset)blocked.current=false;
  const generation=++writeGeneration.current;
  writeQueue.current=writeQueue.current.catch(()=>{}).then(()=>writeSources(json)).then(()=>{if(mounted.current&&generation===writeGeneration.current)setStorageWarning(undefined);},()=>{if(mounted.current&&generation===writeGeneration.current)setStorageWarning('Could not save Brain connections. Changes may be lost after restart.');});
 },[]);
 const load=useCallback(async(selection:Selection,name?:string,persist=true)=>{
  ref.current?.abort();const c=new AbortController();ref.current=c;setBusy(true);setError(undefined);setLibrary(undefined);
  try{
   let source:Source,next=saved.current;
   if(selection.kind==='public'){
    if(!publicAvailable)throw Error('Public connection is native-only');
    const registered=saved.current.repositories.find(r=>r.identity===selection.identity);
    const normalized=repositoryName(name??registered?.name??'');
    const existing=saved.current.repositories.find(r=>r.name===normalized);
    const expected=registered?.identity??existing?.identity;
    if(!expected&&saved.current.repositories.length>=MAX_SOURCES)throw Error('Brain list is full. Remove a connection first.');
    source=await publicSource(normalized,c.signal,expected);
    if(c.signal.aborted)return;
    const identity=checkRepositoryIdentity(expected,source.identity);
    next=registerRepository(saved.current,normalized,identity);
   }else{source=showcaseSource(selection.kind==='engineering');next={...saved.current,selected:selection};}
   const brain=await openBrain(source);
   if(c.signal.aborted)return;
   if(brain)brain.onInvalid=()=>{if(!c.signal.aborted){setLibrary(undefined);setError('Index does not match canonical data. Refresh the library.');c.abort();}};
   setLibrary({source,brain,snapshot:snapshotStatus(source,Date.now())});
   if(persist)save(next);
  }catch(e){if(!c.signal.aborted)setError(e instanceof Error?e.message:'Unable to open library');}
  finally{if(!c.signal.aborted)setBusy(false);}
 },[save]);
 useEffect(()=>{
  let live=true;mounted.current=true;
  readSources().then(raw=>decodeRegistry(raw)).catch(()=>{
   if(live){blocked.current=true;setStorageWarning('Saved Brain list could not be loaded. Reset connections to replace it.');}
   return emptyRegistry();
  }).then(initial=>{
   if(!live)return;saved.current=initial;setRegistry(initial);readyRef.current=true;setReady(true);
   const selection=initial.selected.kind==='public'&&!publicAvailable?{kind:'sample'} as const:initial.selected;
   void load(selection,undefined,false);
  });
  return()=>{live=false;mounted.current=false;readyRef.current=false;ref.current?.abort();};
 },[load]);
 async function openPrivate(identity:string){if(!readyRef.current||!accountRef.current)return;ref.current?.abort();const c=new AbortController();ref.current=c;setLibrary(undefined);setError(undefined);setBusy(true);try{const {repo,token,expiresAt}=await accountRef.current.authorize(identity,c.signal);if(c.signal.aborted)return;const source=await privateSource(repo.name,token,c.signal,repo.identity,expiresAt,()=>{if(!c.signal.aborted){setLibrary(undefined);setBusy(false);setError('Private connection closed. Reopen from GitHub account.');c.abort();}});const brain=await openBrain(source);if(c.signal.aborted)return;if(brain)brain.onInvalid=()=>{if(!c.signal.aborted){setLibrary(undefined);setError('Index does not match canonical data. Reopen the repository.');c.abort();}};setLibrary({source,brain,snapshot:snapshotStatus(source,Date.now())});}catch{if(!c.signal.aborted){setError('Unable to open private Brain. Check GitHub access.');c.abort();setBusy(false);}}finally{if(!c.signal.aborted)setBusy(false);}}
 function cancelOffline(){offlineJob.current?.abort();offlineJob.current=null;}
 function saveOffline(){
  if(!offlineAvailable||busy||offlineDeleting.current||offlineJob.current||!library?.brain||library.source.private||library.offline||!library.snapshot)return;
  const b=library.brain,c=new AbortController(),active=ref.current;if(!active||active.signal.aborted)return;
  offlineJob.current=c;const abort=()=>{c.abort();if(offlineJob.current===c){offlineJob.current=null;setOfflineNotice(undefined);}};active.signal.addEventListener('abort',abort,{once:true});setOfflineNotice('Saving offline copy…');
  void updatePublicSnapshot(offlineStore,b,c.signal).then(()=>{if(!c.signal.aborted)setOfflineNotice('Offline copy saved.');},e=>{if(!c.signal.aborted)setOfflineNotice(e instanceof Error&&e.message==='Offline copy limit reached'?e.message:'Could not save offline copy.');}).finally(()=>{active.signal.removeEventListener('abort',abort);if(offlineJob.current===c)offlineJob.current=null;});
 }
 function openOffline(identity:string){
  if(!offlineAvailable||!readyRef.current||busy||offlineDeleting.current)return;
  const expected=saved.current.repositories.find(r=>r.identity===identity);if(!expected)return;
  cancelOffline();ref.current?.abort();const c=new AbortController();ref.current=c;setBusy(true);setLibrary(undefined);setError(undefined);setOfflineNotice(undefined);
  void loadPublicSnapshot(offlineStore,expected,c.signal).then(result=>{if(c.signal.aborted)return;if(!result)throw Error('No offline copy for this repository.');result.brain.onInvalid=()=>{if(!c.signal.aborted){setLibrary(undefined);setError('Offline copy is invalid.');c.abort();setBusy(false);}};setLibrary({source:result.source,brain:result.brain,offline:{commit:result.commit,capturedAt:result.capturedAt}});},()=>{throw Error('Offline copy unavailable.');}).catch(e=>{if(!c.signal.aborted)setError(e instanceof Error?e.message:'Offline copy unavailable.');}).finally(()=>{if(!c.signal.aborted)setBusy(false);});
 }
 function deleteOfflineCopy(identity?:string){
  if(!offlineAvailable)return;
  offlineDeleting.current++;cancelOffline();setOfflineNotice('Clearing offline copy…');
  void (identity?offlineStore.remove(identity):offlineStore.clear()).then(()=>setOfflineNotice('Offline copy cleared.'),()=>setOfflineNotice('Could not clear offline copy. Retry deletion.')).finally(()=>{offlineDeleting.current--;});
 }
 function removeOffline(identity:string){
  if(!offlineAvailable||!readyRef.current||busy)return;
  if(!saved.current.repositories.some(r=>r.identity===identity))return;
  if(library?.offline&&library.source.identity===identity){ref.current?.abort();setLibrary(undefined);void load({kind:'sample'},undefined,false);}
  deleteOfflineCopy(identity);
 }
 function clearOffline(){
  if(!offlineAvailable)return;
  if(library?.offline){ref.current?.abort();setLibrary(undefined);void load({kind:'sample'},undefined,false);}
  deleteOfflineCopy();
 }
 function choose(selection:Selection,name?:string){if(readyRef.current)void load(selection,name);}
 function removeSaved(identity:string){
  if(!readyRef.current)return;
  // Cancel any in-flight open before changing the list, including a queued
  // open of a repository that is not the previously selected connection.
  ref.current?.abort();setBusy(false);
  const current=saved.current;if(!current.repositories.some(r=>r.identity===identity))return;
  const next=removeRepository(current,identity);
  deleteOfflineCopy(identity);
  // Close the current source before removing its registration. Clear memory
  // shard reuse, not reading positions or tabs (they remain local preferences).
  if(current.selected.kind==='public'&&current.selected.identity===identity){ref.current?.abort();setLibrary(undefined);clearIndexCache();publicBlobCache.clear();save(next);void load({kind:'sample'},undefined,false);}
  else{clearIndexCache();publicBlobCache.clear();save(next);void load(next.selected,undefined,false);}
 }
 function refreshWithoutCache(){
  if(!readyRef.current||busy||!library||library.source.private)return;
  const selection=saved.current.selected;
  if(selection.kind!=='public'||library.source.identity!==selection.identity)return;
  ref.current?.abort();clearIndexCache();publicBlobCache.clear();void load(selection,undefined,false);
 }
 function resetSources(){if(!readyRef.current)return;deleteOfflineCopy();ref.current?.abort();setLibrary(undefined);clearIndexCache();publicBlobCache.clear();save(emptyRegistry(),true);void load({kind:'sample'},undefined,false);}
 function configureAccount(value:string){
  if(!accountAvailable||!account.configurationReady||account.working)return;
  let id:string;try{id=value.trim()?normalizeClientId(value):'';}catch{void accountRef.current?.configure(value);return;}
  if(id===account.clientId&&!account.configurationBlocked&&id)return;
  if(library?.source.private||busy){ref.current?.abort();setLibrary(undefined);setBusy(false);setError(undefined);}
  void accountRef.current?.configure(id);
 }
 return <Context.Provider value={{account,accountAvailable,accountEnabled:!!account.clientId&&!account.configurationBlocked,configureAccount,login:()=>{void accountRef.current?.login();},reloadAccount:()=>{if(library?.source.private){ref.current?.abort();setLibrary(undefined);setBusy(false);setError('Private connection closed. Select a repository after verifying GitHub access.');}void accountRef.current?.reload();},cancelAccount:()=>accountRef.current?.cancel(),logout:()=>{ref.current?.abort();setLibrary(undefined);clearIndexCache();publicBlobCache.clear();void accountRef.current?.logout();void load({kind:'sample'},undefined,false);},openPrivate:identity=>{void openPrivate(identity);},library,busy,error,registry,storageWarning,ready,connect:name=>choose({kind:'public',identity:''},name),openSaved:identity=>choose({kind:'public',identity}),removeSaved,resetSources,refreshWithoutCache,saveOffline,openOffline,clearOffline,removeOffline,offlineNotice,retrySaving:()=>{if(readyRef.current)save(saved.current);},demo:()=>choose({kind:'sample'}),engineering:()=>choose({kind:'engineering'}),cancel:()=>{if(!readyRef.current)return;ref.current?.abort();setBusy(false);setError('Connection canceled');}}}>{children}</Context.Provider>;
}
export function useLibrary(){const s=useContext(Context);if(!s)throw Error('Library provider missing');return s;}
