import type {Source} from './model';
import {isGitObjectId} from './git-object-id';
export type SnapshotStatus={commit:string;openedAt:number;visibility:'public'|'private'};
export function snapshotStatus(source:Source,openedAt:number):SnapshotStatus|undefined{
 const commit=source.key.slice(source.key.lastIndexOf('@')+1);
 if(source.key.startsWith('offline:')||!source.identity?.startsWith('repo-')||!source.key.includes('@')||!isGitObjectId(commit)||!Number.isFinite(openedAt)||openedAt<0||openedAt>8640000000000000)return undefined;
 return {commit,openedAt,visibility:source.private?'private':'public'};
}
