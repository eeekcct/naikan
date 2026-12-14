import {expect,test} from 'bun:test';
import {repositoryName,checkRepositoryIdentity} from '../src/brain/source-registry';

test('normalize GitHub repository names and reject invalid selections',()=>{
 expect(repositoryName(' Owner/Repo ')).toBe('owner/repo');
 for(const name of ['https://github.com/a/b','a/..','a/b?x=1','a/b/c','a/b\\c'])expect(()=>repositoryName(name)).toThrow();
});
test('identity checks fail closed on mismatches and invalid IDs',()=>{
 expect(checkRepositoryIdentity('repo-1','repo-1')).toBe('repo-1');
 expect(()=>checkRepositoryIdentity('repo-1','repo-2')).toThrow();
 for(const invalid of [undefined,'','repo-0','repo-01','repo-1\n'])expect(()=>checkRepositoryIdentity(undefined,invalid)).toThrow();
});
