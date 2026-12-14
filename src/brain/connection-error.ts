// A diagnostic contains only enumerated stages/reasons and a validated status.
// Never attach the original exception, URL, response body, repository or token.
export const connectionStages=['authorization','repository','commit','tree','blob','brain','session'] as const;
export type ConnectionStage=typeof connectionStages[number];
const reasons=["Snapshot connection closed","Request budget reached; reconnect later","GitHub request failed or was canceled","GitHub request timed out","Unexpected GitHub response URL","GitHub authentication failed","GitHub rate limit or denied","Repository or content unavailable","GitHub request failed","Response limit exceeded","Streaming unavailable","GitHub response interrupted","Invalid UTF-8","Invalid GitHub JSON response","Repository visibility or identity does not match the connection","Repository name does not match the selected connection","Repository identity changed or is unavailable. No data was opened.","Empty repository","Invalid snapshot","Directory incomplete","Invalid directory entry","Directory entry budget exceeded","Directory cache budget exceeded","Unsafe path","Not a regular file","Not a regular directory","File unavailable or too large","Blob size mismatch","Git blob integrity mismatch","Repository tree incomplete","File browser limit exceeded","Expected object","Expected text","Expected array","Invalid IDs","Invalid or oversized JSON","JSON too complex","Invalid number","Unsupported Brain manifest","Duplicate required feature","Unsupported required feature","Object budget exceeded; generate a bounded portable index","Live/tombstone overlap","Invalid object identity","Invalid redirect fields","Invalid redirect","Redirect chain or missing target","Invalid home reference","Invalid entry point","Missing entry target","Missing entry view","Missing entry projection","Unknown core object field","Unsupported object","Unsafe content path","Duplicate content path","Invalid relation","Indexed sources must provide exact bytes","Invalid or oversized descriptor","Index integrity mismatch","Unsupported index version","Index shard limit: 32","Invalid index path","Index byte budget exceeded","Unsupported shard version","Index count mismatch","Index membership or order mismatch","Invalid index metadata projection","Incomplete index","Indexed metadata does not match canonical object","Could not verify selected repository","Repository access or visibility changed.","Choose an authorized repository first","Unexpected connection error"] as const;
export type ConnectionReason=typeof reasons[number];
export type ConnectionIssue={stage:ConnectionStage;reason:ConnectionReason;status?:number};
const known=new Set<string>(reasons);
export class ConnectionFailure extends Error{
 readonly issue:ConnectionIssue;
 constructor(stage:ConnectionStage,reason:ConnectionReason,status?:number){
  super(reason);this.name='ConnectionFailure';
  this.issue={stage,reason,...(typeof status==='number'&&Number.isInteger(status)&&status>=100&&status<=599?{status}:{})};
 }
}
export function connectionFailure(error:unknown,stage:ConnectionStage):ConnectionFailure{
 if(error instanceof ConnectionFailure)return error;
 const raw=error instanceof Error?error.message:'';
 const reason:ConnectionReason=known.has(raw)?raw as ConnectionReason:raw.startsWith('Unsupported required feature: ')?'Unsupported required feature':'Unexpected connection error';
 return new ConnectionFailure(stage,reason);
}
// Keep the actionable summary separate from the sanitized diagnostic.
const capacityReasons=new Set<ConnectionReason>(['Response limit exceeded','Directory entry budget exceeded','Directory cache budget exceeded','File browser limit exceeded','Object budget exceeded; generate a bounded portable index','Index shard limit: 32','Index byte budget exceeded','File unavailable or too large','Invalid or oversized JSON','Invalid or oversized descriptor','JSON too complex']);
export function openingFailureMessage(issue:ConnectionIssue):string{
 if(capacityReasons.has(issue.reason))return 'Brain exceeds a supported size or format limit. Check connection diagnostics.';
 if(issue.status===401||issue.status===403||issue.status===404||issue.stage==='authorization'||issue.reason==='Repository visibility or identity does not match the connection'||issue.reason==='Repository name does not match the selected connection'||issue.reason==='Repository identity changed or is unavailable. No data was opened.')return 'Unable to open authorized Brain. Check GitHub access.';
 return 'Unable to open Brain. Check connection diagnostics.';
}
export function requestStage(suffix:string):ConnectionStage{
 return suffix===''?'repository':suffix.startsWith('/commits')?'commit':suffix.startsWith('/git/trees/')?'tree':'blob';
}
// Closing an adapter during opening is not an instruction to abort the
// caller before it can report the original failure. After publication,
// the same close callback must immediately close the visible library.
export function pendingConnection(onClosed:(issue:ConnectionIssue)=>void){
 let closed:ConnectionFailure|undefined,published=false;
 return {
  close(failure?:ConnectionFailure){if(closed)return;closed=failure??new ConnectionFailure('session','Snapshot connection closed');if(published)onClosed(closed.issue);},
  check(){if(closed)throw closed;},
  publish(){if(closed)throw closed;published=true;},
  failure(error:unknown,stage:ConnectionStage){const f=connectionFailure(error,stage);return closed&&f.issue.reason==='Snapshot connection closed'?closed.issue:f.issue;}
 };
}
