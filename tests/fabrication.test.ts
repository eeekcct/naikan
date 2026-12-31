import { expect, test } from 'bun:test';
import { blueprint, resolveResource } from '../src/brain/blueprint';
import { readDocument } from '../src/brain/blueprint-document';
import { fabrication, planInputs, relatedRecords, trialDesign } from '../src/brain/fabrication';
import { fixtureSource, indexedFiles } from '../src/brain/fixture';
import { profile } from '../src/brain/graph-profiles';
import { sha256 } from '../src/brain/hash';
import { detailObject, openBrain, utf8, type Dict } from '../src/brain/model';
import { tableModel } from '../src/core/reader-content';

const tablePath = 'objects/sheets/cut.csv';
const table = 'item,mm\r\n"front, left",40\r\nback,40\r\n';
function sample() {
  const files: Record<string, string> = {
    'brain.json': JSON.stringify({
      protocol: 'brain',
      version: '0.1.0-draft',
      id: 'swatch',
      title: 'Felt',
      objects: ['design', 'plan', 'trial', 'sheets'],
    }),
    'objects/sheets/square.svg': '<svg width="40mm" height="40mm"/>',
    [tablePath]: table,
  };
  const ref = (target: string) => ({ type: 'references', target });
  const add = (id: string, type: string, data: Dict) => {
    files['objects/' + id + '/object.json'] = JSON.stringify({
      id,
      type,
      title: id,
      status: 'active',
      revision: 1,
      created_at: '2026-01-01T00:00:00Z',
      updated_at: '2026-01-01T00:00:00Z',
      ...data,
    });
  };
  const pin = (path: string) => ({
    object: 'sheets',
    revision: 1,
    path,
    sha256: sha256(utf8(files['objects/sheets/' + path])),
  });
  const inputs = [
    { id: 'outline', file: pin('square.svg') },
    { id: 'sizes', file: pin('cut.csv') },
  ];
  const components = ['front', 'back'].map((id) => ({
    id,
    label: id,
    resources: ['sheet', 'cuts'],
  }));
  const wrap = (data: unknown) => ({ version: 1, data });
  add('sheets', 'asset', {
    content: [
      { path: 'square.svg', role: 'primary', media_type: 'image/svg+xml' },
      { path: 'cut.csv', role: 'attachment', media_type: 'text/csv' },
    ],
  });
  add('design', 'project', {
    relations: [ref('sheets'), ref('plan')],
    profiles: {
      'brain:blueprint': wrap({
        intent: 'Sew two squares',
        primary: 'sheet',
        components,
        connections: [{ id: 'seam', label: 'Bind', from: 'front', to: 'back' }],
        specifications: [{ id: 'edge', label: 'Side', basis: 'adopted', value: 40, unit: 'mm' }],
        resources: [
          { id: 'sheet', label: 'Pattern', role: 'drawing', ...pin('square.svg') },
          { id: 'cuts', label: 'Sizes', role: 'reference', ...pin('cut.csv') },
          { id: 'sew', label: 'Stitching', role: 'recipe', object: 'plan', revision: 1 },
        ],
      }),
      'brain:fabrication': wrap({
        scope: 'Two samples',
        datum: {
          origin: 'Top left',
          axes: 'X right, Y down',
          unit: 'mm',
          scale: '1:1',
          tolerances: '±1 mm',
        },
        parts: components.map((c) => ({
          component: c.id,
          drawings: ['sheet'],
          dimensions: ['edge'],
          quantity: 1,
          material: 'Felt',
          finish: 'Raw',
          geometry: 'Square',
        })),
        joints: [{ connection: 'seam', fit: 'Stitch 2 mm from left edge', motion: '0–180°' }],
        documents: ['cuts'],
        plan: 'sew',
      }),
    },
  });
  add('plan', 'concept', {
    relations: [{ type: 'depends_on', target: 'sheets' }],
    profiles: {
      'brain:procedure': wrap({
        steps: [{ id: 'make', title: 'Bind', instructions: 'Cut and sew.' }],
      }),
      'brain:recipe': wrap({
        goal: 'Swatch',
        environment: [],
        inputs: inputs.map((input) => ({ ...input, required: true })),
        outputs: [{ id: 'pair', description: 'Swatch' }],
        steps: [
          { step: 'make', inputs: ['outline', 'sizes'], outputs: ['pair'], checks: ['side'] },
        ],
        checks: [{ id: 'side', output: 'pair', method: 'Measure', criterion: '40 ±1 mm' }],
      }),
    },
  });
  add('trial', 'record', {
    relations: [ref('design'), ref('plan'), ref('sheets')],
    profiles: {
      'brain:fabrication-run': wrap({
        design: { object: 'design', revision: 1 },
        isolation: 'Synthetic example. No original specimen.',
      }),
      'brain:recipe-run': wrap({
        recipe: { object: 'plan', revision: 1 },
        at: '2026-01-01T00:00:00Z',
        environment: [],
        inputs: inputs,
        outputs: [{ id: 'pair', description: 'Sample' }],
        steps: [{ step: 'make', status: 'pass' }],
        results: [{ check: 'side', status: 'fail', observation: '45 mm' }],
      }),
    },
  });
  return files;
}
async function load(files = sample()) {
  const reads: string[] = [];
  const b = (await openBrain(
    fixtureSource(indexedFiles(files), 'swatch', 'swatch', (path) => reads.push(path)),
  ))!;
  const detail = (id: string) => detailObject(b, b.objects.get(id)!);
  const o = await detail('design'),
    d = blueprint(o)!,
    f = fabrication(o, d)!;
  return { b, o, d, f, reads, detail };
}
test('indexed fabrication resolves leaf, dimensions, motion and incoming record without extra reads', async () => {
  const { b, o, f, reads, detail } = await load();
  expect(f.parts.get('front')?.dimensions).toEqual(['edge']);
  expect(f.joints.get('seam')?.motion).toBe('0–180°');
  expect(relatedRecords(b, o).map((r) => r.id)).toEqual(['trial']);
  expect(reads.filter((p) => p.startsWith('objects/'))).toEqual(['objects/design/object.json']);
  const plan = await resolveResource(b, o, f.plan);
  expect(planInputs(b, f, plan!)?.size).toBe(2);
  // Matching a design does not change a failing observation.
  const trial = await detail('trial');
  expect(await trialDesign(b, trial)).toBe(o);
  expect(profile(trial.raw, 'brain:recipe-run')?.results).toMatchObject([{ status: 'fail' }]);
  expect(reads.some((p) => p.startsWith('objects/sheets/'))).toBe(false);
});
test('invalid production information never removes the base design', async () => {
  const { o, d } = await load();
  const raw = profile(o.raw, 'brain:fabrication')!;
  expect(
    fabrication(o, {
      ...d,
      specifications: d.specifications.map((s) => ({ ...s, basis: 'estimated' })),
    }),
  ).toBeUndefined();
  expect(fabrication(o, { ...d, connections: [] })).toBeUndefined();
  expect(
    fabrication(o, { ...d, resources: d.resources.filter((r) => r.id !== 'cuts') }),
  ).toBeUndefined();
  const parts = raw.parts as Dict[];
  parts[0].component = 'back';
  expect(fabrication(o, d)).toBeUndefined();
  expect(blueprint(o)?.primary).toBe('sheet');
});
test('plan requires exact, necessary, nonduplicated document pins and declared dependencies', async () => {
  const { b, f, detail } = await load();
  const plan = await detail('plan');
  expect(planInputs(b, f, plan)?.get('sizes')).toBe(f.files[1]);
  expect(planInputs(b, { ...f, owner: { ...f.owner, relations: [] } }, plan)).toBeUndefined();
  const items = profile(plan.raw, 'brain:recipe')!.inputs as Dict[];
  items[0].required = false;
  expect(planInputs(b, f, plan)).toBeUndefined();
  items[0].required = true;
  items[1].file = items[0].file;
  expect(planInputs(b, f, plan)).toBeUndefined();
});
test('no historical substitution through changed sheets, plan, trial input or redirected design', async () => {
  for (const id of ['sheets', 'plan', 'design', 'trial', 'redirect']) {
    const files = sample(),
      path = 'objects/' + (id === 'redirect' ? 'design' : id) + '/object.json';
    const obj = JSON.parse(files[path]);
    if (id === 'trial')
      obj.profiles['brain:recipe-run'].data.inputs[0].substitution = 'Original file missing';
    else obj.revision++;
    files[path] = JSON.stringify(
      id === 'redirect' ? { id: 'design', type: 'redirect', revision: 2, target: 'plan' } : obj,
    );
    const b = (await openBrain(fixtureSource(indexedFiles(files))))!;
    const trial = await detailObject(b, b.objects.get('trial')!);
    expect(await trialDesign(b, trial)).toBeUndefined();
  }
});
test('verify bytes before showing inert text or a table and recheck session after async reads', async () => {
  const { b, o, f, reads } = await load();
  const [sheet, cut] = f.files;
  const asset = (await resolveResource(b, o, cut))!;
  expect(reads).not.toContain(tablePath);
  expect(await readDocument(b, asset, cut)).toEqual({
    kind: 'table',
    header: ['item', 'mm'],
    rows: [
      ['front, left', '40'],
      ['back', '40'],
    ],
  });
  expect((await readDocument(b, asset, sheet)).kind).toBe('text');
  await expect(readDocument(b, asset, { ...cut, sha256: '0'.repeat(64) })).rejects.toThrow();
  await expect(readDocument(b, asset, { ...cut, revision: 2 })).rejects.toThrow();
  const cancel = new AbortController();
  b.source.sessionOnly = true;
  b.source.mediaSession = cancel.signal;
  b.source.readBytes = async () => {
    cancel.abort();
    return utf8(table);
  };
  await expect(readDocument(b, asset, cut)).rejects.toThrow();
});
test('ragged tables stay readable and text paging preserves supplementary characters', async () => {
  const { b, o, f } = await load();
  const cut = f.files[1],
    asset = (await resolveResource(b, o, cut))!;
  for (const value of ['one,two\n1,2,3\n', 'abc' + 'a'.repeat(5996) + '📐\nrest,extra']) {
    b.source.readBytes = async () => utf8(value);
    const result = await readDocument(b, asset, { ...cut, sha256: sha256(utf8(value)) });
    expect(result.kind === 'text' && result.pages.join('')).toBe(value);
  }
});

test('short coordinate rows use the compact table budget only for pinned documents', async () => {
  const { b, o, f } = await load();
  const cut = f.files[1],
    asset = (await resolveResource(b, o, cut))!;
  const bytes = utf8('x,y,z\n' + '1,2,3\n'.repeat(13_500));
  expect(tableModel(bytes, 'csv')).toEqual({ status: 'size', limit: 'rows' });
  b.source.readBytes = async () => bytes;
  const result = await readDocument(b, asset, { ...cut, sha256: sha256(bytes) });
  expect(result.kind === 'table' && result.rows.length).toBe(13_500);
  expect(tableModel(utf8('x\n'.repeat(20_001)), 'csv', 'compact')).toEqual({
    status: 'size',
    limit: 'rows',
  });
  expect(tableModel(new Uint8Array(524289), 'csv', 'compact')).toEqual({
    status: 'size',
    limit: 'bytes',
  });
});
