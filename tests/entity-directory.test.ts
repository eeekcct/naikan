import {expect, test} from 'bun:test';
import {entityDirectory, matchDirectory} from '../src/brain/entity-directory';
import {collection, openBrain, type Obj} from '../src/brain/model';
import {showcaseSource} from '../src/brain/showcase';
import {ENTITY} from '../src/brain/graph-profiles';

test('search a small indexed directory without fetching bodies or mixing subjects', async () => {
  const b = (await openBrain(showcaseSource(true)))!;
  const rows = collection(b, b.objects.get('directory')!);
  const index = entityDirectory(rows)!;
  expect(index.kinds.size).toBe(3);
  const result = matchDirectory(index, ' ＥＣＨＯ　field ', 'item');
  expect(result.total).toBe(2);
  expect(result.matches.map(o=>o.id)).toEqual(['field-unit']);
  expect(result.aliases.get('field-unit')).toBe('Echo');
  expect(result.counts.get('product-model')).toBe(1);
  expect(matchDirectory(index,'database','item').matches).toEqual([]);
  expect(matchDirectory(index,'','').matches).toEqual(rows);
  expect(matchDirectory(index,'recorder','').aliases.size).toBe(0);
  expect(b.full.size).toBe(0);
  expect(entityDirectory([...rows, b.objects.get('project-lab')!])).toBeUndefined();
  expect(entityDirectory([])).toBeUndefined();
});

test('keep open kinds and stable order across pages even for identical names', () => {
  const rows = Array.from({length:20000}, (_,i) => ({
    id:String(i), title:'Sample', aliases:[], tags:['entity:item'],
    raw:{profiles:{[ENTITY]:{version:1,data:{kind:i%2?'__proto__':'lab:probe'}}}},
  } as unknown as Obj));
  const index=entityDirectory(rows)!;
  const result=matchDirectory(index,'sample','lab:probe');
  expect(result.matches.length).toBe(10000);
  expect(result.matches[50]).toBe(rows[100]);
  expect(result.counts.get('__proto__')).toBe(10000);
  expect(matchDirectory(index,'','missing').matches.length).toBe(20000);
});
