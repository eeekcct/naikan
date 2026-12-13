import {createContext,useCallback,useContext,useEffect,useRef,useState,type ReactNode} from 'react';
import {AppState} from 'react-native';
import {watchAuthorization} from './authorization-monitor';
import {androidPrivacy,privacyBridge} from './privacy-platform';
import {armPrivacy,privacyTicket,releasePrivacy,observePrivacyActivity,type PrivacyLease} from './privacy-core';
import {bindPrivateReading} from './private-reading-session';
import {offlineAvailable,offlineStore} from './offline-store';
import {updatePublicSnapshot,loadPublicSnapshot} from './offline-snapshot';
import {snapshotStatus,type SnapshotStatus} from './snapshot-status';
import {showcaseSource} from './showcase';
import {openBrain,type Brain,type Source} from './model';
import {AccountSession,accountAvailable,type AccountView} from './account-session';
import {pendingConnection,type ConnectionIssue,type ConnectionStage} from './connection-error';
import {normalizeClientId} from './client-id';
import {privateSource} from './private-source';
import {publicBlobCache} from './blob-cache';
import {clearIndexCache} from './index-cache';
import {emptyRegistry,decodeRegistry,encodeRegistry,registerRepository,removeRepository,checkRepositoryIdentity,MAX_SOURCES,type Registry,type Selection} from './source-registry';
import {readSources,writeSources} from './source-storage';
type Library={source:Source;brain:Brain|null;snapshot?:SnapshotStatus;offline?:{commit:string;capturedAt:number}};
type State={privacy?:PrivacyLease;account:AccountView;accountEnabled:boolean;accountAvailable:boolean;configureAccount(value:string):void;login():void;reloadAccount():void;cancelAccount():void;logout():void;openPrivate(identity:string):void;library?:Library;busy:boolean;error?:string;connectionIssue?:ConnectionIssue;registry:Registry;storageWarning?:string;ready:boolean;connect(name:string):void;openSaved(identity:string):void;removeSaved(identity:string):void;resetSources():void;refreshWithoutCache():void;saveOffline():void;openOffline(identity:string):void;clearOffline():void;removeOffline(identity:string):void;offlineNotice?:string;retrySaving():void;demo():void;engineering():void;cancel():void};
const Context=createContext<State|null>(null);
export function LibraryProvider({children}:{children:ReactNode}){
 const [library,setLibrary]=useState<Library>(),[busy,setBusy]=useState(true),[error,setError]=useState<string>(),[registry,setRegistry]=useState<Registry>(emptyRegistry),[storageWarning,setStorageWarning]=useState<string>(),[ready,setReady]=useState(false);
 const [privacy,setPrivacy]=useState<PrivacyLease>();
 const privacyRef=useRef<PrivacyLease|undefined>(undefined);
 const [connectionIssue,setConnectionIssue]=useState<ConnectionIssue>();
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
 // The bundled sample is a Web-only test surface. Native startup never opens a
 // repository (including a previously registered public repository) before login.
 const load=useCallback(async(selection:Selection,_name?:string,persist=true)=>{
  if(accountAvailable||selection.kind==='public')return;
  ref.current?.abort();const c=new AbortController();ref.current=c;setBusy(true);setError(undefined);setLibrary(undefined);
  try{const source=showcaseSource(selection.kind==='engineering'),brain=await openBrain(source);if(c.signal.aborted)return;
   if(brain)brain.onInvalid=()=>{if(!c.signal.aborted){setLibrary(undefined);setError('Index does not match canonical data. Refresh the library.');c.abort();}};
   setLibrary({source,brain,snapshot:snapshotStatus(source,Date.now())});if(persist)save({...saved.current,selected:selection});
  }catch(e){if(!c.signal.aborted)setError(e instanceof Error?e.message:'Unable to open library');}finally{if(!c.signal.aborted)setBusy(false);}
 },[save]);
 useEffect(()=>{
  let live=true;mounted.current=true;
  readSources().then(raw=>decodeRegistry(raw)).catch(()=>{
   if(live){blocked.current=true;setStorageWarning('Saved Brain list could not be loaded. Reset connections to replace it.');}
   return emptyRegistry();
  }).then(initial=>{
   if(!live)return;saved.current=initial;setRegistry(initial);readyRef.current=true;setReady(true);
   if(accountAvailable){setBusy(false);return;}
   const selection=initial.selected.kind==='public'?{kind:'sample'} as const:initial.selected;
   void load(selection,undefined,false);
  });
  return()=>{live=false;mounted.current=false;readyRef.current=false;ref.current?.abort();};
 },[load]);
 // Both visibilities use the App user token and a fresh installation membership
 // check. GitHub's public API visibility is not an authorization shortcut.
 async function openPrivate(identity:string){
  if(!readyRef.current||!accountRef.current||!account.signedIn||account.working||busy||!account.repositories.some(r=>r.identity===identity))return;
  ref.current?.abort();const c=new AbortController();ref.current=c;setLibrary(undefined);setError(undefined);setConnectionIssue(undefined);setBusy(true);
  let stage:ConnectionStage='authorization';
  const gate=pendingConnection(issue=>{if(!c.signal.aborted){setLibrary(undefined);setBusy(false);setError('GitHub connection closed. Select an authorized repository again.');setConnectionIssue(issue);c.abort();}});
  try{
   const {repo,token,expiresAt}=await accountRef.current.authorize(identity,c.signal);if(c.signal.aborted)return;
   if(repo.private&&androidPrivacy){
    const lease=armPrivacy(privacyBridge(),c.signal);
    privacyRef.current=lease;setPrivacy(lease);
    await lease.id;
    if(c.signal.aborted)return;
   }
   stage='repository';
   const source=await privateSource(repo.name,token,c.signal,repo.identity,expiresAt,failure=>{if(!c.signal.aborted)gate.close(failure);},repo.private?'private':'public');
   if(c.signal.aborted)return;gate.check();stage='brain';
   const brain=await openBrain(source);if(c.signal.aborted)return;gate.check();
   if(brain)brain.onInvalid=()=>{if(!c.signal.aborted){setLibrary(undefined);setError('Index does not match canonical data. Reopen the repository.');setConnectionIssue({stage:'brain',reason:'Indexed metadata does not match canonical object'});c.abort();setBusy(false);}};
   if(!repo.private){
    const prior=saved.current;const existing=prior.repositories.some(r=>r.identity===repo.identity);
    if(existing||prior.repositories.length<MAX_SOURCES){try{save(registerRepository(prior,repo.name,checkRepositoryIdentity(repo.identity,source.identity)));}catch{/* A local preference conflict does not authorize a different repository. */}}
   }
   gate.publish();if(brain&&source.private)bindPrivateReading(brain,c.signal);setLibrary({source,brain,snapshot:snapshotStatus(source,Date.now())});
  }catch(e){if(!c.signal.aborted){setError('Unable to open authorized Brain. Check GitHub access.');setConnectionIssue(gate.failure(e,stage));c.abort();setBusy(false);}}finally{if(!c.signal.aborted)setBusy(false);}
 }
 // Live sources (both visibilities) recheck selected-installation membership
 // once per minute and on foreground resume. An explicitly opened public
 // offline copy retains its existing offline/expiry contract.
 useEffect(()=>{
  if(!accountAvailable||!library||library.offline||!library.source.identity||!accountRef.current)return;
  const c=ref.current,a=accountRef.current;if(!c||c.signal.aborted)return;
  const expected={identity:library.source.identity,name:library.source.label,private:!!library.source.private};
  const lease=expected.private&&androidPrivacy?privacyRef.current:undefined;
  let activity:ReturnType<typeof observePrivacyActivity>|undefined;
  const close=(result:'removed'|'unavailable')=>{
   if(c.signal.aborted||ref.current!==c)return;
   if(result==='unavailable')a.invalidateInventory();
   c.abort();setLibrary(undefined);setBusy(false);clearIndexCache();publicBlobCache.clear();
   setError(result==='removed'?'Repository access or visibility changed.':'Could not verify GitHub access. Check your connection and retry.');
   setConnectionIssue({stage:'authorization',reason:result==='removed'?'Repository access or visibility changed.':'Could not verify selected repository'});
  };
  const monitor=watchAuthorization(c.signal,async signal=>{
   if(expected.private&&androidPrivacy&&(!lease||lease.owner!==c.signal))return 'unavailable';
   const epoch=lease?await privacyTicket(lease,signal):-1;
   if(lease&&epoch<0){await activity?.refresh();return 'unavailable';}
   const result=await a.revalidate(expected,signal);
   if(result!=='valid'||!lease)return result;
   if(await releasePrivacy(lease,epoch,signal))return 'valid';
   // A native focus change may precede its JS event. Refresh the native
   // revision so an interrupted check is canceled, not treated as denial.
   if(!signal.aborted)await activity?.refresh();
   return 'unavailable';
  },close,undefined,undefined,!lease&&AppState.currentState!=='background'&&AppState.currentState!=='inactive');
  if(lease){
   try{
    activity=observePrivacyActivity(privacyBridge(),state=>{
     // A newer native revision always cancels any previous check.
     monitor.setActive(false);monitor.setActive(state.active);
    },()=>close('unavailable'));
   }catch{close('unavailable');}
   return()=>{activity?.stop();monitor.stop();};
  }
  const sub=AppState.addEventListener('change',state=>monitor.setActive(state==='active'));
  return()=>{sub.remove();monitor.stop();};
 },[library]);
 function cancelOffline(){offlineJob.current?.abort();offlineJob.current=null;}
 function saveOffline(){
  if(!offlineAvailable||busy||offlineDeleting.current||offlineJob.current||!library?.brain||library.source.private||library.offline||!library.snapshot||!account.signedIn||!account.repositories.some(r=>r.identity===library.source.identity&&!r.private)||!saved.current.repositories.some(r=>r.identity===library.source.identity))return;
  const b=library.brain,c=new AbortController(),active=ref.current;if(!active||active.signal.aborted)return;
  offlineJob.current=c;const abort=()=>{c.abort();if(offlineJob.current===c){offlineJob.current=null;setOfflineNotice(undefined);}};active.signal.addEventListener('abort',abort,{once:true});setOfflineNotice('Saving offline copy…');
  void updatePublicSnapshot(offlineStore,b,c.signal).then(()=>{if(!c.signal.aborted)setOfflineNotice('Offline copy saved.');},e=>{if(!c.signal.aborted)setOfflineNotice(e instanceof Error&&e.message==='Offline copy limit reached'?e.message:'Could not save offline copy.');}).finally(()=>{active.signal.removeEventListener('abort',abort);if(offlineJob.current===c)offlineJob.current=null;});
 }
 function openOffline(identity:string){
  if(!offlineAvailable||!readyRef.current||busy||offlineDeleting.current||!accountRef.current||!account.signedIn||account.working||!account.repositories.some(r=>r.identity===identity&&!r.private))return;
  const expected=saved.current.repositories.find(r=>r.identity===identity);if(!expected)return;
  cancelOffline();ref.current?.abort();const c=new AbortController();ref.current=c;setBusy(true);setLibrary(undefined);setError(undefined);setConnectionIssue(undefined);setOfflineNotice(undefined);
  // A saved public snapshot is not an authentication credential. Recheck the
  // installation and current visibility online before opening cached bytes.
  void (async()=>{
   const {repo,expiresAt}=await accountRef.current!.authorize(identity,c.signal);
   if(c.signal.aborted)return;if(repo.private||repo.name!==expected.name)throw Error('Repository access or visibility changed.');
   const result=await loadPublicSnapshot(offlineStore,expected,c.signal);if(c.signal.aborted)return;if(!result)throw Error('No offline copy for this repository.');
   const close=()=>{if(!c.signal.aborted){setLibrary(undefined);setBusy(false);setError('GitHub connection closed. Select an authorized repository again.');c.abort();}};
   if(expiresAt<=Date.now()){close();return;}const expiry=setTimeout(close,expiresAt-Date.now());c.signal.addEventListener('abort',()=>clearTimeout(expiry),{once:true});
   result.brain.onInvalid=()=>{if(!c.signal.aborted){setLibrary(undefined);setError('Offline copy is invalid.');c.abort();setBusy(false);}};
   setLibrary({source:result.source,brain:result.brain,offline:{commit:result.commit,capturedAt:result.capturedAt}});
  })().catch(()=>{if(!c.signal.aborted){setError('Offline copy unavailable. Verify GitHub access online first.');c.abort();setBusy(false);}}).finally(()=>{if(!c.signal.aborted)setBusy(false);});
 }
 function deleteOfflineCopy(identity?:string){
  if(!offlineAvailable)return;
  offlineDeleting.current++;cancelOffline();setOfflineNotice('Clearing offline copy…');
  void (identity?offlineStore.remove(identity):offlineStore.clear()).then(()=>setOfflineNotice('Offline copy cleared.'),()=>setOfflineNotice('Could not clear offline copy. Retry deletion.')).finally(()=>{offlineDeleting.current--;});
 }
 function removeOffline(identity:string){
  if(!offlineAvailable||!readyRef.current||busy)return;
  if(!saved.current.repositories.some(r=>r.identity===identity))return;
  if(library?.offline&&library.source.identity===identity){ref.current?.abort();setLibrary(undefined);if(!accountAvailable)void load({kind:'sample'},undefined,false);}
  deleteOfflineCopy(identity);
 }
 function clearOffline(){
  if(!offlineAvailable)return;
  if(library?.offline){ref.current?.abort();setLibrary(undefined);if(!accountAvailable)void load({kind:'sample'},undefined,false);}
  deleteOfflineCopy();
 }
 function choose(selection:Selection,name?:string){if(readyRef.current&&!accountAvailable)void load(selection,name);}
 function removeSaved(identity:string){
  if(!readyRef.current)return;
  // Cancel any in-flight open before changing the list, including a queued
  // open of a repository that is not the previously selected connection.
  ref.current?.abort();setBusy(false);
  const current=saved.current;if(!current.repositories.some(r=>r.identity===identity)){setLibrary(undefined);return;}
  const next=removeRepository(current,identity);
  deleteOfflineCopy(identity);
  // Close the current source before removing its registration. Clear memory
  // shard reuse, not reading positions or tabs (they remain local preferences).
  if(current.selected.kind==='public'&&current.selected.identity===identity){ref.current?.abort();setLibrary(undefined);clearIndexCache();publicBlobCache.clear();save(next);if(!accountAvailable)void load({kind:'sample'},undefined,false);}
  else{clearIndexCache();publicBlobCache.clear();save(next);setLibrary(undefined);if(!accountAvailable)void load(next.selected,undefined,false);}
 }
 function refreshWithoutCache(){
  if(!readyRef.current||busy||!library||library.source.private)return;
  const identity=library.source.identity;if(!identity||!account.repositories.some(r=>r.identity===identity&&!r.private))return;
  clearIndexCache();publicBlobCache.clear();void openPrivate(identity);
 }
 function resetSources(){if(!readyRef.current)return;deleteOfflineCopy();ref.current?.abort();setLibrary(undefined);clearIndexCache();publicBlobCache.clear();save(emptyRegistry(),true);if(!accountAvailable)void load({kind:'sample'},undefined,false);}
 function configureAccount(value:string){
  if(!accountAvailable||!account.configurationReady||account.working||busy)return;
  let id:string;try{id=value.trim()?normalizeClientId(value):'';}catch{void accountRef.current?.configure(value);return;}
  if(id===account.clientId&&!account.configurationBlocked&&id)return;
  ref.current?.abort();cancelOffline();setLibrary(undefined);setBusy(false);setError(undefined);setConnectionIssue(undefined);clearIndexCache();publicBlobCache.clear();
  void accountRef.current?.configure(id);
 }
 return <Context.Provider value={{privacy,account,accountAvailable,accountEnabled:!!account.clientId&&!account.configurationBlocked,configureAccount,login:()=>{void accountRef.current?.login();},reloadAccount:()=>{ref.current?.abort();cancelOffline();setLibrary(undefined);setBusy(false);setError(undefined);setConnectionIssue(undefined);clearIndexCache();publicBlobCache.clear();void accountRef.current?.reload();},cancelAccount:()=>accountRef.current?.cancel(),logout:()=>{ref.current?.abort();cancelOffline();setLibrary(undefined);setBusy(false);setError(undefined);setConnectionIssue(undefined);clearIndexCache();publicBlobCache.clear();void accountRef.current?.logout();if(!accountAvailable)void load({kind:'sample'},undefined,false);},openPrivate:identity=>{void openPrivate(identity);},library,busy,error,connectionIssue,registry,storageWarning,ready,connect:name=>{void name;setError('Select a repository authorized by your GitHub App.');},openSaved:identity=>{void openPrivate(identity);},removeSaved,resetSources,refreshWithoutCache,saveOffline,openOffline,clearOffline,removeOffline,offlineNotice,retrySaving:()=>{if(readyRef.current)save(saved.current);},demo:()=>choose({kind:'sample'}),engineering:()=>choose({kind:'engineering'}),cancel:()=>{if(!readyRef.current)return;ref.current?.abort();setLibrary(undefined);setBusy(false);setConnectionIssue(undefined);setError('Connection canceled');}}}>{children}</Context.Provider>;
}
export function useLibrary(){const s=useContext(Context);if(!s)throw Error('Library provider missing');return s;}
