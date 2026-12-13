import {test,expect} from 'bun:test';
import {publicSource} from '../src/brain/public-source.native';
test('native anonymous repository adapter fails closed',async()=>{await expect(publicSource('owner/public',new AbortController().signal)).rejects.toThrow('authorized by your GitHub App');});
