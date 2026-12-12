import {test,expect} from 'bun:test';
import {gitBlobId,PublicBlobCache} from '../src/brain/blob-cache';
import {utf8} from '../src/brain/model';
test('git blob known hashes including empty blob',()=>{expect(gitBlobId(utf8('hello'))).toBe('b6fc4c620b67d95f953a5c1c1230aaab5db5a1b0');expect(gitBlobId(utf8(''))).toBe('e69de29bb2d1d6434b8b29ae775ad8c2e48c5391');});
test('cache isolates repositories and returns defensive copies, enforces byte and entry caps',()=>{const c=new PublicBlobCache(5,2),a=utf8('hello'),sha=gitBlobId(a);c.put('repo-1',sha,a);a[0]=1;expect(c.get('repo-2',sha,5)).toBeUndefined();const b=c.get('repo-1',sha,5)!;b[0]=1;expect(c.get('repo-1',sha,5)![0]).toBe(104);const x=utf8('x');c.put('repo-1',gitBlobId(x),x);expect(c.get('repo-1',sha,5)).toBeUndefined();expect(()=>c.put('repo-1',sha,x)).toThrow('integrity');c.clear();expect(c.get('repo-1',gitBlobId(x),1)).toBeUndefined();});
