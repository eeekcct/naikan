import { expect, test } from 'bun:test';
import { glb } from '../src/brain/glb';
import { bounds } from '../src/brain/model-renderer';
import { binding, loadPreview, state } from '../src/brain/model-preview';
import { recipeLink } from '../src/brain/recipe-pin';
import { sha256 } from '../src/brain/hash';
import { fixtureSource, indexedFiles } from '../src/brain/fixture';
import { fullObject, openBrain, utf8, type Dict } from '../src/brain/model';

function triangle(extra: Dict = {}) {
  const data = new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 1, 0, 0, 0, 0, 0, 2]);
  const text = utf8(
    JSON.stringify({
      asset: { version: '2.0' },
      scene: 0,
      scenes: [{ nodes: [0] }],
      nodes: [{ mesh: 0, extras: { brainNodeId: 'node' } }],
      meshes: [{ primitives: [{ attributes: { POSITION: 0 } }] }],
      buffers: [{ byteLength: data.byteLength }],
      bufferViews: [{ buffer: 0, byteLength: data.byteLength }],
      accessors: [
        { bufferView: 0, type: 'VEC3', count: 3, componentType: 5126 },
        { bufferView: 0, type: 'SCALAR', count: 2, componentType: 5126, byteOffset: 36 },
        { bufferView: 0, type: 'VEC3', count: 2, componentType: 5126, byteOffset: 44 },
      ],
      animations: [
        {
          channels: [{ sampler: 0, target: { node: 0, path: 'translation' } }],
          samplers: [{ input: 1, output: 2 }],
        },
      ],
      ...extra,
    }),
  );
  const n = (text.length + 3) & ~3,
    bytes = new Uint8Array(28 + n + data.byteLength);
  bytes.fill(32);
  new Uint32Array(bytes.buffer, 0, 5).set([0x46546c67, 2, bytes.length, n, 0x4e4f534a]);
  bytes.set(text, 20);
  new Uint32Array(bytes.buffer, 20 + n, 2).set([data.byteLength, 0x004e4942]);
  bytes.set(new Uint8Array(data.buffer), 28 + n);
  return bytes;
}
const bytes = triangle(),
  hash = sha256(bytes);
async function sample(
  mapHash = hash,
  revision = 1,
  version = 2,
  setup?: (files: Record<string, string>) => void,
) {
  const data = {
    model: 'test.glb',
    parts: 'map.json',
    sha256: hash,
    animations: [{ id: 'open', index: 0 }],
    controls: [{ id: 'lift', animation: 'open', min: 0, max: 100, default: 0, start: 0, end: 1 }],
  };
  const base = {
    type: 'asset',
    revision: 1,
    status: 'active',
    created_at: '2026-01-01T00:00:00Z',
    updated_at: '2026-01-01T00:00:00Z',
  };
  const files: Record<string, string> = {
    'brain.json': JSON.stringify({
      protocol: 'brain',
      version: '0.1.0-draft',
      id: 'test',
      title: 'Demo',
      objects: ['shape', 'pair'],
      required_features: ['brain:publishing-v1'],
    }),
    'objects/shape/object.json': JSON.stringify({
      ...base,
      id: 'shape',
      title: 'Shape',
      content: [
        { role: 'primary', path: 'test.glb', media_type: 'model/gltf-binary' },
        { role: 'attachment', path: 'map.json', media_type: 'application/json' },
      ],
      profiles: { 'brain:model-3d': { version, data } },
    }),
    'objects/shape/map.json': JSON.stringify({
      version: 1,
      modelSha256: mapHash,
      parts: [
        { id: 'face', nodes: ['node'], label: 'Face', links: [{ type: 'references', target: 'pair' }] },
      ],
      groups: [{ id: 'all', label: 'All', parts: ['face'] }],
    }),
    'objects/pair/object.json': JSON.stringify({
      ...base,
      id: 'pair',
      title: 'Pair',
      relations: [{ type: 'depends_on', target: 'shape' }],
      profiles: {
        'brain:scene-3d': {
          version: 1,
          data: {
            instances: [
              { id: 'left', object: 'shape', revision: 1 },
              {
                id: 'right',
                object: 'shape',
                revision,
                translation: [2, 0, 0],
                controls: { lift: 50 },
                visibility: { all: false },
              },
            ],
          },
        },
      },
    }),
  };
  setup?.(files);
  const reads: string[] = [];
  const source = fixtureSource(indexedFiles(files), 'demo', 'demo', (p) => reads.push(p));
  source.readModel = async (path) => {
    reads.push(path);
    return bytes;
  };
  const b = (await openBrain(source))!;
  return {
    b,
    reads,
    model: () => fullObject(b, b.objects.get('shape')!),
    pair: b.objects.get('pair')!,
    signal: new AbortController().signal,
  };
}
test('an indexed model is lazy, reused once per scene, and placements have independent state', async () => {
  const { b, reads, model, pair, signal } = await sample();
  expect(binding(await model())?.sha256).toBe(hash);
  expect(reads.some((x) => x.endsWith('.glb'))).toBe(false);
  const result = await loadPreview(b, pair, signal);
  expect(result.partial).toBe(false);
  expect(reads.filter((x) => x.endsWith('.glb'))).toEqual(['objects/shape/test.glb']);
  const [a, z] = result.placements;
  expect(a.map.parts[0].links).toEqual([]);
  expect(state(a, a.initial).visible('node', 'face')).toBe(true);
  expect(state(z, z.initial).visible('node')).toBe(false);
  expect(state(z, z.initial).world[0][12]).toBe(2);
  expect(state(z, z.initial).world[0][14]).toBe(1);
  expect(bounds(result).span).toBeGreaterThan(3);
});
test('bad part map leaves geometry and unrelated placements available', async () => {
  const { b, pair, signal } = await sample('0'.repeat(64), 2);
  const preview = await loadPreview(b, pair, signal);
  expect(preview.partial).toBe(true);
  expect(preview.badMap).toBe(true);
  expect(preview.placements).toHaveLength(1);
  expect(preview.placements[0].map.parts).toHaveLength(0);
});
test('stale, changed and cancelled model reads fail closed', async () => {
  const { b, model, signal } = await sample();
  const o = await model();
  expect(binding(o, 0)).toBeUndefined();
  const c = new AbortController();
  c.abort();
  await expect(loadPreview(b, o, c.signal)).rejects.toThrow();
  b.source.readModel = async () => triangle({ asset: { version: '2.0', generator: 'different' } });
  await expect(loadPreview(b, o, signal)).rejects.toThrow();
  const old = await sample(hash, 1, 1);
  await expect(old.model()).rejects.toThrow('Retired');
});
test('no external resources, malformed views, cycles or oversized accessors', () => {
  for (const extra of [
    { buffers: [{ byteLength: 68, uri: 'file:test' }] },
    { images: [{ uri: 'https://invalid.test/pixel' }] },
    { nodes: [{ children: [0] }] },
    { bufferViews: [{ buffer: 0, byteOffset: 64, byteLength: 4 }] },
    { accessors: [{ type: 'VEC3', componentType: 5126, count: 1e10, bufferView: 0 }] },
  ])
    expect(() => glb(triangle(extra))).toThrow();
});

test('a corrupt map does not bypass visibility checks for a different model', async () => {
  const { b, pair, signal } = await sample('0'.repeat(64), 1, 2, (files) => {
    const manifest = JSON.parse(files['brain.json']);
    manifest.objects.push('other');
    files['brain.json'] = JSON.stringify(manifest);
    const copy = JSON.parse(files['objects/shape/object.json']);
    files['objects/other/object.json'] = JSON.stringify({ ...copy, id: 'other' });
    const map = JSON.parse(files['objects/shape/map.json']);
    files['objects/other/map.json'] = JSON.stringify({ ...map, modelSha256: hash });
    const scene = JSON.parse(files['objects/pair/object.json']);
    scene.relations.push({ type: 'depends_on', target: 'other' });
    const instances = scene.profiles['brain:scene-3d'].data.instances;
    instances[1].object = 'other';
    instances.push({ id: 'invalid', object: 'other', revision: 1, visibility: { missing: false } });
    files['objects/pair/object.json'] = JSON.stringify(scene);
  });
  const preview = await loadPreview(b, pair, signal);
  expect(preview.placements.map((p) => p.path)).toEqual(['pair/left', 'pair/right']);
  expect(preview.partial).toBe(true);
  expect(preview.badMap).toBe(true);
  expect(preview.placements[1].map.parts).toHaveLength(1);
});

test('an explicit model revision uses the retained edition without falling forward', async () => {
  const { b, model, signal } = await sample(hash, 1, 2, (files) => {
    const path = 'objects/shape/object.json';
    const shape = JSON.parse(files[path]);
    shape.revision = 2;
    const profile = shape.profiles['brain:model-3d'];
    profile.data = {
      ...profile.data,
      sha256: '0'.repeat(64),
      previous: [{ revision: 1, binding: profile.data }],
    };
    files[path] = JSON.stringify(shape);
  });
  const obj = await model();
  expect((await loadPreview(b, obj, signal, 1)).placements[0].map.parts[0].id).toBe('face');
  await expect(loadPreview(b, obj, signal, 2)).rejects.toThrow();
  await expect(loadPreview(b, obj, signal, 3)).rejects.toThrow();
});

async function retained() {
  let mapHash = '';
  const fixture = await sample(hash, 1, 2, (files) => {
    const path = 'objects/shape/object.json';
    const shape = JSON.parse(files[path]);
    shape.revision = 2;
    const p = shape.profiles['brain:model-3d'];
    p.data = {
      ...p.data,
      model: 'new.glb',
      parts: 'new.json',
      previous: [{ revision: 1, binding: p.data }],
    };
    shape.content.push(
      { ...shape.content[0], path: 'new.glb' },
      { ...shape.content[1], path: 'new.json' },
    );
    files[path] = JSON.stringify(shape);
    mapHash = sha256(utf8(files['objects/shape/map.json']));
  });
  const owner = { ...fixture.pair, relations: [{ type: 'references', target: 'shape' }] };
  const modelPin = { object: 'shape', revision: 1, path: 'test.glb', sha256: hash };
  const mapPin = { ...modelPin, path: 'map.json', sha256: mapHash };
  return { ...fixture, owner, modelPin, mapPin };
}

test('recipe links offer retained files lazily, keep current navigation and require an exact identity and edge', async () => {
  const { b, owner, pair, modelPin, mapPin, reads } = await retained();
  const before = reads.length;
  const link = (f: Dict) => recipeLink(b, owner, f, 'references');
  expect(link(modelPin)?.pin).toBe(modelPin);
  expect(recipeLink(b, pair, mapPin, 'depends_on')?.pin).toBe(mapPin);
  expect(recipeLink(b, pair, mapPin, 'references')).toBeUndefined();
  expect(link({ object: 'shape', revision: 2 })).toEqual({
    target: b.objects.get('shape')!,
    pin: undefined,
  });
  b.redirects.set('old', 'shape');
  for (const change of [
    { revision: 3 },
    { revision: 0 },
    { revision: 0.5 },
    { path: 'missing.glb' },
    { object: 'old' },
    { sha256: 'bad' },
    { path: undefined },
  ])
    expect(link({ ...modelPin, ...change })).toBeUndefined();
  b.objects.get('shape')!.status = 'archived';
  expect(link(mapPin)).toBeUndefined();
  b.objects.get('shape')!.status = 'active';
  b.invalid = true;
  expect(link(modelPin)).toBeUndefined();
  expect(reads.length).toBe(before);
});

test('retained model and part map pins load only the selected files, once each', async () => {
  for (const kind of ['modelPin', 'mapPin'] as const) {
    const sample = await retained();
    const { b, owner, reads, signal } = sample;
    const { target, pin } = recipeLink(b, owner, sample[kind], 'references')!;
    const preview = await loadPreview(b, target, signal, pin!.revision, pin);
    expect(preview.placements[0].map.parts[0].id).toBe('face');
    expect(reads.filter((p) => p.startsWith('objects/shape/'))).toEqual([
      'objects/shape/object.json',
      'objects/shape/test.glb',
      'objects/shape/map.json',
    ]);
  }
});

test('unavailable editions, unrelated files, identity changes and incorrect digests cannot fall forward', async () => {
  const { b, model, modelPin, mapPin, signal } = await retained();
  const obj = await model();
  for (const pin of [
    { ...modelPin, object: 'other' },
    { ...modelPin, revision: 2 },
    { ...modelPin, path: 'new.glb' },
    { ...mapPin, path: 'new.json' },
    { ...modelPin, sha256: '0'.repeat(64) },
    { ...mapPin, sha256: '0'.repeat(64) },
  ])
    await expect(loadPreview(b, obj, signal, 1, pin)).rejects.toThrow();
  const previous = binding(obj)!.previous as Dict[];
  previous.push(previous[0]);
  await expect(loadPreview(b, obj, signal, 1, modelPin)).rejects.toThrow();
  previous.length = 0;
  await expect(loadPreview(b, obj, signal, 1, modelPin)).rejects.toThrow();
});

test('a missing pinned map blocks its own preview but still permits a verified model', async () => {
  const { b, model, modelPin, mapPin, signal } = await retained();
  const obj = await model();
  const read = b.source.readBytes!;
  b.source.readBytes = async (path) => {
    if (path.endsWith('/map.json')) throw Error('missing');
    return read(path);
  };
  await expect(loadPreview(b, obj, signal, 1, mapPin)).rejects.toThrow();
  expect((await loadPreview(b, obj, signal, 1, modelPin)).badMap).toBe(true);
});
