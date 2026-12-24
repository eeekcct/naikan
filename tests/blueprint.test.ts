import { expect, test } from 'bun:test';
import {
  blueprint,
  referenced,
  resolveResource,
  resourceGroups,
  shortcutLabel,
  type Resource,
} from '../src/brain/blueprint';
import { fixture, fixtureSource, indexedFiles } from '../src/brain/fixture';
import { detailObject, openBrain, type Dict } from '../src/brain/model';

const spec = { id: 'ordered', label: 'FIFO', value: false, basis: 'requirement' } as const;
const resource: Resource = {
  id: 'guide',
  label: 'Instructions',
  role: 'reference',
  object: 'guide',
  revision: 1,
};
async function design(data: Dict, refs = ['guide'], type = 'concept') {
  const p = 'objects/notes/object.json',
    raw = JSON.parse(fixture[p]);
  raw.type = type;
  raw.profiles = {
    'brain:blueprint': { version: 1, data: { intent: 'Collect messages', ...data } },
  };
  raw.relations = refs.map((target) => ({ type: 'references', target }));
  const reads: string[] = [];
  const b = (await openBrain(
    fixtureSource(indexedFiles({ ...fixture, [p]: JSON.stringify(raw) }), 'demo', 'demo', (p) =>
      reads.push(p),
    ),
  ))!;
  const o = await detailObject(b, b.objects.get('notes')!);
  return { b, o, parsed: blueprint(o)!, reads };
}
test('one model uses the plain 3D action while scenes and multiple models keep distinct names', () => {
  const model = { ...resource, role: 'model', label: 'Assembly' } as const;
  expect(shortcutLabel(model, '3Dモデル', true)).toEqual({ title: '3Dモデル', caption: '' });
  expect(
    shortcutLabel({ ...model, label: '3Dモデル' }, '3Dモデル', true, 'まずはここから'),
  ).toEqual({ title: '3Dモデル', caption: 'まずはここから' });
  expect(shortcutLabel(model, '3D model', false)).toEqual({
    title: 'Assembly',
    caption: '3D model',
  });
  expect(shortcutLabel({ ...model, role: 'scene', label: '内部構造' }, '3Dシーン', true)).toEqual({
    title: '内部構造',
    caption: '',
  });
});

test('overview separates the main view, 3D choices, drawings and supporting material without reads', async () => {
  const resources: Resource[] = [
    { ...resource, id: 'detail', role: 'diagram' },
    { ...resource, id: 'shape', role: 'model', parts: [{ component: 'a', part: 'mesh' }] },
    { ...resource, id: 'main', role: 'drawing' },
    { ...resource, id: 'assembly', role: 'scene' },
    { ...resource, id: 'plan', role: 'recipe' },
    resource,
  ];
  const { parsed, reads } = await design({
    resources,
    primary: 'main',
    components: [{ id: 'a', label: 'A', resources: ['detail'] }],
    specifications: [{ ...spec, component: 'a', evidence: ['guide'] }],
  });
  const groups = resourceGroups(parsed);
  expect(groups.primary?.id).toBe('main');
  expect(groups.models.map((r) => r.id)).toEqual(['shape', 'assembly']);
  expect(groups.drawings.map((r) => r.id)).toEqual(['detail', 'main']);
  expect(groups.documents.map((r) => r.id)).toEqual(['plan', 'guide']);
  const focus = resourceGroups(parsed, parsed.components[0]);
  expect(focus.primary).toBeUndefined();
  expect(focus.models.map((r) => r.id)).toEqual(['shape']);
  expect(focus.drawings.map((r) => r.id)).toEqual(['detail']);
  expect(focus.documents).toEqual([resource]);
  expect(reads).not.toContain('objects/guide/object.json');
  const main3d = resourceGroups({ ...parsed, primary: 'assembly' });
  expect(main3d.primary?.id).toBe('assembly');
  expect(main3d.models.map((r) => r.id)).toEqual(['shape']);
  expect(resourceGroups({ ...parsed, primary: undefined }).primary).toBeUndefined();
});

test('indexed projects load optional blueprints without web or graph flags', async () => {
  const { b, parsed, reads } = await design({ specifications: [spec] }, [], 'project');
  expect(b.features).toEqual([]);
  expect(blueprint(b.objects.get('notes')!)).toBeUndefined();
  expect(parsed.specifications).toEqual([spec]);
  expect(reads.filter((path) => path === 'objects/notes/object.json')).toHaveLength(1);
});

test('invalid containment cannot turn part specifications into whole-design claims', async () => {
  const { parsed } = await design({
    components: [
      { id: 'ok', label: 'Controller' },
      { id: 'cycle', label: 'Loop', parent: 'cycle' },
      { id: 'orphan', label: 'Channel', parent: 'missing' },
    ],
    connections: [{ id: 'broken', from: 'ok', to: 'orphan', label: 'Data' }],
    specifications: [spec, { ...spec, id: 'lost', component: 'cycle' }],
  });
  expect(parsed.incomplete).toBe(true);
  expect(parsed.components.map((item) => item.id)).toEqual(['ok']);
  expect(parsed.specifications).toEqual([spec]);
  expect(parsed.connections).toEqual([]);
});

test('repeated component-part pairs and unknown components do not duplicate controls', async () => {
  const link = { component: 'ok', part: 'switch' };
  const { parsed } = await design({
    components: [{ id: 'ok', label: 'Controller' }],
    resources: [
      { ...resource, role: 'model', parts: [link, link, { ...link, component: 'missing' }] },
    ],
  });
  expect(parsed.incomplete).toBe(true);
  expect(parsed.resources[0].parts).toEqual([link]);
});

test('specification-only design preserves false and does not infer a primary resource', async () => {
  const { parsed, o } = await design({ specifications: [spec], resources: [resource] });
  expect(parsed.incomplete).toBe(false);
  expect(parsed.specifications[0].value).toBe(false);
  expect(parsed.primary).toBeUndefined();
  expect(blueprint({ ...o, type: 'asset' })).toBeUndefined();
  expect(
    blueprint({
      ...o,
      raw: { ...o.raw, profiles: { 'brain:blueprint': { version: 2, data: { intent: 'x' } } } },
    }),
  ).toBeUndefined();
});
test('local containment is ordered independently of feedback connections', async () => {
  const { parsed } = await design({
    components: [
      { id: 'child', label: 'Queue', parent: 'root' },
      { id: 'root', label: 'Service' },
    ],
    connections: [{ id: 'retry', label: 'Retry', from: 'child', to: 'child' }],
    resources: [
      {
        ...resource,
        role: 'model',
        parts: [
          { component: 'root', part: 'a' },
          { component: 'child', part: 'a' },
          { component: 'child', part: 'b' },
        ],
      },
    ],
    primary: 'guide',
  });
  expect(parsed.components.map((c) => c.id)).toEqual(['root', 'child']);
  expect(parsed.connections).toHaveLength(1);
  expect(parsed.resources[0].parts).toHaveLength(3);
  expect(parsed.primary).toBe('guide');
  expect(parsed.incomplete).toBe(false);
});
test('bad local references, cycles, duplicate keys and malformed pins leave independent specs readable', async () => {
  const { parsed } = await design({
    specifications: [spec, { ...spec, id: 'wrong', unit: 's' }],
    components: [{ id: 'a', label: 'Loop', parent: 'a' }],
    resources: [
      resource,
      resource,
      { ...resource, id: 'broken', path: '../file', sha256: 'a'.repeat(64) },
      { ...resource, id: 'partial', path: 'body.md' },
    ],
    primary: 'guide',
  });
  expect(parsed.incomplete).toBe(true);
  expect(parsed.components).toEqual([]);
  expect(parsed.specifications).toEqual([spec]);
  expect(parsed.resources).toEqual([]);
  expect(parsed.primary).toBeUndefined();
});
test('resources are lazy and validate the named revision, role, edge, identity and file', async () => {
  const { b, o, reads } = await design({ specifications: [spec], resources: [resource] }, [
    'old-guide',
  ]);
  expect(referenced(b, o, 'old-guide')?.id).toBe('guide');
  expect(referenced(b, o, o.id)).toBeUndefined();
  for (const pin of [{ object: 'old-guide' }, { revision: 2 }, { object: 'notes' }]) {
    expect(await resolveResource(b, o, { ...resource, ...pin })).toBeUndefined();
  }
  expect(await resolveResource(b, { ...o, relations: [] }, resource)).toBeUndefined();
  expect(reads).not.toContain('objects/guide/object.json');
  expect((await resolveResource(b, o, resource))?.id).toBe('guide');
  for (const role of ['recipe', 'scene', 'model', 'blueprint', 'record', 'decision'] as const) {
    expect(await resolveResource(b, o, { ...resource, role })).toBeUndefined();
  }
  expect(
    await resolveResource(b, o, { ...resource, path: 'missing.jpg', sha256: '0'.repeat(64) }),
  ).toBeUndefined();
  expect(reads.some((path) => path.endsWith('.md'))).toBe(false);
  b.invalid = true;
  expect(await resolveResource(b, o, resource)).toBeUndefined();
});
