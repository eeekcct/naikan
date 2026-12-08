import {expect, test} from 'bun:test';
import {readEligibleInventory} from '../../src/core/githubInventory';
import {GitHubTransport} from '../../src/core/githubTransport';
import {clock, json} from './helpers';

const selected = (id: number, type = 'User', ownerId = 7) => ({id, repository_selection: 'selected', suspended_at: null, target_type: type, target_id: ownerId, account: {id: ownerId, type}});
const repo = (id: number, pull: unknown = true) => ({id, name: 'fixture', owner: {login: 'sample-owner'}, default_branch: 'main', permissions: {pull}});

test('builds the intersection across installation and repository pages, deduped by numeric ID', async () => {
  const paths: string[] = [];
  const transport = new GitHubTransport(async url => {
    const {pathname, searchParams} = new URL(url);
    paths.push(pathname + ':' + searchParams.get('page'));
    switch (paths.at(-1)) {
      case '/user:null': return json({id: 7});
      case '/user/installations:1': return json({total_count: 5, installations: [selected(1), selected(2, 'User', 8), {...selected(3), suspended_at: 'fixture'}]}, {headers: {Link: '<https://api.github.com/user/installations?page=2&per_page=100>; rel="next"'}});
      case '/user/installations:2': return json({total_count: 5, installations: [selected(4, 'Organization', 9), {...selected(5), repository_selection: 'all'}]});
      case '/user/installations/1/repositories:1': return json({total_count: 3, repositories: [repo(12), repo(13, false)]}, {headers: {Link: '<https://api.github.com/user/installations/1/repositories?per_page=100&page=2>; rel="next"'}});
      case '/user/installations/1/repositories:2': return json({total_count: 3, repositories: [repo(14, 'true')]});
      case '/user/installations/4/repositories:1': return json({total_count: 1, repositories: [repo(12)]});
      default: throw new Error('unexpected route');
    }
  }, clock());
  const result = await readEligibleInventory(transport, 'ghu_fixture', {deadline: 1000});
  expect(result.accountId).toBe(7);
  expect([...result.repositories.keys()]).toEqual([12]);
  expect(paths).toHaveLength(6);
});

test.each([
  '<https://invalid.example/user/installations?per_page=100&page=2>; rel="next"',
  '<https://api.github.com/user/installations?per_page=100&page=3>; rel="next"',
  '<https://api.github.com/user/installations?per_page=100&page=2&page=2>; rel="next"',
  null,
])('fails closed on invalid link or incomplete total: %s', async link => {
  let calls = 0;
  const transport = new GitHubTransport(async () => ++calls === 1 ? json({id: 7}) : json({total_count: 2, installations: [selected(1)]}, {headers: link ? {Link: link} : {}}), clock());
  await expect(readEligibleInventory(transport, 'ghu_fixture', {})).rejects.toMatchObject({code: 'invalid-response'});
  expect(calls).toBe(2);
});
