import {test,expect} from 'bun:test';
import {ConnectionFailure,connectionFailure,pendingConnection,openingFailureMessage} from '../src/brain/connection-error';
import {copyUserCode,validUserCode} from '../src/brain/user-code';
test('a protocol error is sanitized even when an unsupported feature contains private text',()=>{
 expect(connectionFailure(Error('Unsupported required feature: secret-repository'), 'brain').issue).toEqual({stage:'brain',reason:'Unsupported required feature'});
 expect(connectionFailure(Error('ghu_secret https://api.github.com/repos/owner/private'),'brain').issue).toEqual({stage:'brain',reason:'Unexpected connection error'});
 expect(new ConnectionFailure('repository','GitHub request failed',999).issue.status).toBeUndefined();
});
test('closure during Brain load cannot publish a closed snapshot or overwrite the original cause',()=>{
 const issues:unknown[]=[],gate=pendingConnection(issue=>issues.push(issue)),failure=new ConnectionFailure('blob','GitHub authentication failed',401);
 gate.close(failure);expect(issues).toEqual([]);expect(gate.failure(Error('Snapshot connection closed'),'brain')).toEqual(failure.issue);expect(()=>gate.publish()).toThrow('authentication failed');
});
test('copy accepts only the displayed short-lived user code, never a token or device code',async()=>{
 const copied:string[]=[];const write=async(v:string)=>{copied.push(v);return true;};
 expect(await copyUserCode('ABCD-EFGH',write)).toBe(true);
 for(const v of ['ghu_'+'A'.repeat(40),'D'.repeat(40),'ABCD-EFGH\n','abcd-efgh',''])expect(await copyUserCode(v,write)).toBe(false);
 expect(validUserCode('ABCD-EFGH\n')).toBe(false);expect(copied).toEqual(['ABCD-EFGH']);expect(await copyUserCode('ABCD-EFGH',async()=>false)).toBe(false);expect(await copyUserCode('ABCD-EFGH',async()=>{throw Error('clipboard unavailable');})).toBe(false);
});

test('size failures do not ask users to change GitHub authorization',()=>{
 const size='Brain exceeds a supported size or format limit. Check connection diagnostics.';
 expect(openingFailureMessage(connectionFailure(Error('Object budget exceeded; generate a bounded portable index'),'brain').issue)).toBe(size);
 expect(openingFailureMessage(connectionFailure(Error('Response limit exceeded'),'tree').issue)).toBe(size);
 expect(openingFailureMessage(new ConnectionFailure('repository','GitHub authentication failed',401).issue)).toBe('Unable to open authorized Brain. Check GitHub access.');
 expect(openingFailureMessage(connectionFailure(Error('Invalid GitHub JSON response'),'tree').issue)).toBe('Unable to open Brain. Check connection diagnostics.');
});
