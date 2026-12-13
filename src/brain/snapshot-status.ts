import type {Source} from './model';
export type SnapshotStatus={commit:string;openedAt:number;visibility:'public'|'private'};
export function snapshotStatus(source:Source,openedAt:number):SnapshotStatus|undefined{
 const match=/@([a-f0-9]{40})$/.exec(source.key);
 if(source.key.startsWith('offline:')||!source.identity?.startsWith('repo-')||!match||!Number.isFinite(openedAt)||openedAt<0||openedAt>8640000000000000)return undefined;
 return {commit:match[1],openedAt,visibility:source.private?'private':'public'};
}
