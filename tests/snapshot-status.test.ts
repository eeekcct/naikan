import {expect,test} from 'bun:test';
import {snapshotStatus} from '../src/brain/snapshot-status';
import type {Source} from '../src/brain/model';
const sample:Source={key:'sample',label:'sample',paths:[],async read(){return '';}};
test('snapshot status distinguishes a pinned remote snapshot from an offline sample',()=>{
 const commit='a'.repeat(40),s={...sample,key:'owner/repo@'+commit,identity:'repo-1'};
 expect(snapshotStatus(s,123)).toEqual({commit,openedAt:123,visibility:'public'});
 expect(snapshotStatus({...s,private:true},123)?.visibility).toBe('private');
 expect(snapshotStatus(sample,123)).toBeUndefined();
 expect(snapshotStatus({...s,key:'offline:'+s.key},123)).toBeUndefined();
 expect(snapshotStatus(s,NaN)).toBeUndefined();
 expect(snapshotStatus({...s,key:'owner/repo@abc'},123)).toBeUndefined();
});

test('snapshot status accepts SHA-256 but rejects malformed or newline-terminated commits',()=>{const commit='c'.repeat(64),s={...sample,key:'owner/repo@'+commit,identity:'repo-1'};expect(snapshotStatus(s,123)?.commit).toBe(commit);expect(snapshotStatus({...s,key:s.key+'\n'},123)).toBeUndefined();expect(snapshotStatus({...s,key:commit},123)).toBeUndefined();});
