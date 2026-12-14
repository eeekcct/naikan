import {test,expect} from 'bun:test';
import {createHash} from 'node:crypto';
import {gitObjectFormat,isGitObjectId} from '../src/brain/git-object-id';
import {gitBlobId,matchesGitBlob} from '../src/brain/blob-cache';
import {utf8} from '../src/brain/model';
test('git blob known hashes including empty blob',()=>{expect(gitBlobId(utf8('hello'))).toBe('b6fc4c620b67d95f953a5c1c1230aaab5db5a1b0');expect(gitBlobId(utf8(''))).toBe('e69de29bb2d1d6434b8b29ae775ad8c2e48c5391');});

test('Git SHA-1 and SHA-256 match independent Node crypto object hashes, including binary and boundary sizes',()=>{
 for(const format of ['sha1','sha256'] as const)for(const n of [0,1,47,48,55,56,63,64,65,511,512*1024]){
  const bytes=Uint8Array.from({length:n},(_,i)=>(i*131+255)&255);
  const expected=createHash(format).update('blob '+n+'\0').update(bytes).digest('hex');
  expect(gitBlobId(bytes,format)).toBe(expected);expect(matchesGitBlob(bytes,expected,format)).toBe(true);
  expect(matchesGitBlob(bytes,expected,format==='sha1'?'sha256':'sha1')).toBe(false);
 }
});
test('reject unsupported, noncanonical and mixed Git IDs',()=>{
 for(const id of ['', 'a'.repeat(39),'a'.repeat(41),'a'.repeat(63),'a'.repeat(65),'A'.repeat(64),'a'.repeat(40)+'\n','g'.repeat(64),null])expect(isGitObjectId(id)).toBe(false);
 expect(gitObjectFormat('a'.repeat(40))).toBe('sha1');expect(gitObjectFormat('a'.repeat(64))).toBe('sha256');
 expect(isGitObjectId('a'.repeat(64),'sha1')).toBe(false);
});
