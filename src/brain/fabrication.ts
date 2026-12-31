import { blueprint, referenced, resolveResource, type Design, type Resource } from './blueprint';
import { documentTypes } from './blueprint-document';
import { profile, record } from './graph-profiles';
import { sha256 } from './hash';
import { canonical, current, fullObject, isId, type Brain, type Dict, type Obj } from './model';
import { recipeLink } from './recipe-pin';

type Part = {
  component: string;
  quantity: number;
  drawings: string[];
  dimensions: string[];
  geometry: string;
  material: string;
  finish: string;
};
type Joint = { connection: string; fit: string; motion: string };
type Datum = { origin: string; axes: string; unit: string; scale: string; tolerances: string };
export type Fabrication = {
  owner: Obj;
  scope: string;
  datum: Datum;
  parts: Map<string, Part>;
  joints: Map<string, Joint>;
  files: Resource[];
  plan: Resource;
};

const text = (s: unknown): s is string => typeof s === 'string' && !!s.trim();
const ids = (v: unknown): v is string[] =>
  Array.isArray(v) && !!v.length && v.every(isId) && new Set(v).size === v.length;
const pinKey = (f: Dict) => JSON.stringify([f.object, f.revision, f.path, f.sha256]);
const drawing = (r: Resource) => r.role === 'drawing' || r.role === 'diagram';
const emptyDigest = sha256(new Uint8Array());

// Only use local IDs in this exact blueprint. A malformed companion must not
// change which resources are available through the ordinary blueprint.
export function fabrication(o: Obj, design: Design): Fabrication | undefined {
  const f = profile(o.raw, 'brain:fabrication');
  if (!f || design.incomplete || !text(f.scope) || !record(f.datum)) return;
  const datum = f.datum;
  if (![datum.origin, datum.axes, datum.unit, datum.scale, datum.tolerances].every(text)) return;
  const plan = design.resources.find((r) => r.id === f.plan && r.role === 'recipe');
  if (!plan || !Array.isArray(f.parts) || !f.parts.length) return;
  const parents = new Set(design.components.map((c) => c.parent));
  const leaves = new Map(design.components.filter((c) => !parents.has(c.id)).map((c) => [c.id, c]));
  const specs = new Map(design.specifications.map((s) => [s.id, s]));
  const parts = new Map<string, Part>(),
    sheets = new Set<string>();
  for (const p of f.parts) {
    if (
      !record(p) ||
      !isId(p.component) ||
      parts.has(p.component) ||
      !Number.isSafeInteger(p.quantity) ||
      Number(p.quantity) < 1 ||
      !text(p.geometry) ||
      !text(p.material) ||
      !text(p.finish) ||
      !ids(p.drawings) ||
      !ids(p.dimensions)
    )
      return;
    const leaf = leaves.get(p.component);
    if (!leaf) return;
    const links = new Set(leaf.resources);
    for (const id of p.drawings) {
      if (!links.has(id)) return;
      sheets.add(id);
    }
    for (const id of p.dimensions) {
      const spec = specs.get(id);
      if (
        !spec ||
        spec.basis !== 'adopted' ||
        !spec.unit ||
        typeof spec.value !== 'number' ||
        (spec.component !== undefined && spec.component !== leaf.id)
      )
        return;
    }
    parts.set(leaf.id, p as Part);
  }
  if (parts.size !== leaves.size) return;
  const joints = new Map<string, Joint>(),
    connections = new Set(design.connections.map((c) => c.id));
  if (f.joints !== undefined && (!Array.isArray(f.joints) || !f.joints.length)) return;
  for (const j of f.joints ?? []) {
    if (
      !record(j) ||
      !isId(j.connection) ||
      !connections.delete(j.connection) ||
      !text(j.fit) ||
      !text(j.motion)
    )
      return;
    joints.set(j.connection, j as Joint);
  }
  if (connections.size || (f.documents !== undefined && !ids(f.documents))) return;
  const docs = new Set<string>(f.documents);
  if ([...docs].some((id) => sheets.has(id))) return;
  const files = design.resources.filter((r) => docs.has(r.id) || sheets.has(r.id));
  if (
    files.length !== sheets.size + docs.size ||
    new Set(files.map(pinKey)).size !== files.length ||
    !files.some((r) => r.id === design.primary && drawing(r)) ||
    !files.every(
      (r) =>
        r.path &&
        r.sha256 &&
        r.sha256 !== emptyDigest &&
        (drawing(r) || (docs.has(r.id) && (r.role === 'reference' || r.role === 'source'))),
    )
  )
    return;
  return { owner: o, scope: f.scope, datum: datum as Datum, parts, joints, files, plan };
}

// Compare full pins, never local IDs or labels alone. This compares declarations,
// not the underlying file bytes, which we check only on explicit selection.
export function planInputs(b: Brain, f: Fabrication, plan: Obj) {
  const recipe = profile(plan.raw, 'brain:recipe');
  const remaining = new Map(f.files.map((r) => [pinKey(r), r])),
    byId = new Map<string, Resource>();
  if (
    plan.id !== f.plan.object ||
    plan.revision !== f.plan.revision ||
    !recipe ||
    !Array.isArray(recipe.inputs) ||
    recipe.inputs.length !== remaining.size
  )
    return;
  const dependencies = new Set(
    plan.relations.filter((e) => e.type === 'depends_on').map((e) => canonical(b, e.target)?.id),
  );
  for (const item of recipe.inputs) {
    if (
      !record(item) ||
      !isId(item.id) ||
      byId.has(item.id) ||
      item.required !== true ||
      !record(item.file)
    )
      return;
    const key = pinKey(item.file),
      source = remaining.get(key);
    if (
      !source ||
      !isId(item.file.object) ||
      !recipeLink(b, plan, item.file, 'depends_on') ||
      referenced(b, f.owner, source.object)?.revision !== source.revision
    )
      return;
    remaining.delete(key);
    byId.set(item.id, source);
  }
  for (const r of f.files) {
    const file = b.objects.get(r.object)?.content.find((c) => c.path === r.path);
    const media = file?.media_type.toLowerCase();
    if (
      !media ||
      (!media.startsWith('image/') &&
        !['application/pdf', 'application/dxf', 'application/x-dxf'].includes(media) &&
        (drawing(r) || !documentTypes.has(media)))
    )
      return;
    dependencies.delete(r.object);
  }
  if (dependencies.size) return;
  return byId;
}

// Metadata omits profiles. Only call them related records until the reader
// opens a particular record and its exact profile and version can be checked.
export function relatedRecords(b: Brain, design: Obj) {
  return Array.from(b.objects.values()).filter(
    (o) =>
      o.type === 'record' &&
      o.status === 'active' &&
      o.relations.some(
        (e) => e.type === 'references' && canonical(b, e.target)?.id === design.id,
      ) &&
      current(b, o),
  );
}

export async function trialDesign(b: Brain, recordObject: Obj) {
  const f = profile(recordObject.raw, 'brain:fabrication-run');
  const run = profile(recordObject.raw, 'brain:recipe-run');
  if (
    !f ||
    !text(f.isolation) ||
    !record(f.design) ||
    !record(run?.recipe) ||
    recordObject.type !== 'record' ||
    recordObject.status !== 'active'
  )
    return;
  const target = recipeLink(b, recordObject, f.design, 'references')?.target;
  if (!target || target.revision !== f.design.revision) return;
  const owner = await fullObject(b, target);
  const d = blueprint(owner),
    design = d && fabrication(owner, d);
  if (
    !design ||
    run.recipe.object !== design.plan.object ||
    run.recipe.revision !== design.plan.revision ||
    !recipeLink(b, recordObject, run.recipe, 'references')
  )
    return;
  const plan = await resolveResource(b, owner, design.plan);
  const inputs = plan && planInputs(b, design, plan);
  if (!inputs || !Array.isArray(run.inputs)) return;
  const files = new Set(design.files.map(pinKey));
  for (const input of run.inputs) {
    if (!record(input) || !isId(input.id)) return;
    const source = inputs.get(input.id);
    if (
      !source ||
      input.substitution !== undefined ||
      !record(input.file) ||
      pinKey(source) !== pinKey(input.file) ||
      !recipeLink(b, recordObject, input.file, 'references')
    )
      return;
    inputs.delete(input.id);
  }
  if (
    b.invalid ||
    inputs.size ||
    !Array.isArray(run.outputs) ||
    run.outputs.some((item) => !record(item) || (record(item.file) && files.has(pinKey(item.file))))
  )
    return;
  return owner;
}
