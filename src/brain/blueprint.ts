import { profile, record } from './graph-profiles';
import {
  canonical,
  current,
  fullObject,
  isId,
  safePath,
  type Brain,
  type Dict,
  type Obj,
} from './model';
import { binding, scene } from './model-preview';

type Row = { id: string; label: string };
export type Component = Row & { description?: string; parent?: string; resources?: string[] };
type Connection = Row & { from: string; to: string; description?: string };
type Specification = Row & {
  component?: string;
  value: number | string | boolean;
  unit?: string;
  basis: 'requirement' | 'reported' | 'observed' | 'estimated' | 'adopted';
  rationale?: string;
  evidence?: string[];
};
export type Resource = Row & {
  role:
    | 'drawing'
    | 'diagram'
    | 'model'
    | 'scene'
    | 'recipe'
    | 'material'
    | 'record'
    | 'decision'
    | 'source'
    | 'reference'
    | 'blueprint';
  object: string;
  revision: number;
  path?: string;
  sha256?: string;
  parts?: { component: string; part: string }[];
};
export type Design = {
  intent: string;
  subject?: string;
  primary?: string;
  components: Component[];
  connections: Connection[];
  specifications: Specification[];
  resources: Resource[];
  incomplete: boolean;
};
const text = (s: unknown) => typeof s === 'string' && !!s.trim();
const optional = (s: unknown) => s === undefined || text(s);
const ids = (v: unknown) =>
  v === undefined || (Array.isArray(v) && v.every(isId) && v.length === new Set(v).size);
function validResource(r: Dict) {
  if (
    !isId(r.object) ||
    !Number.isSafeInteger(r.revision) ||
    Number(r.revision) < 1 ||
    ![
      'drawing',
      'diagram',
      'model',
      'scene',
      'recipe',
      'material',
      'record',
      'decision',
      'source',
      'reference',
      'blueprint',
    ].some((role) => role === r.role)
  )
    return false;
  if (r.path !== undefined || r.sha256 !== undefined) {
    if (
      !['drawing', 'diagram', 'source', 'reference'].some((role) => role === r.role) ||
      typeof r.path !== 'string' ||
      !safePath(r.path) ||
      typeof r.sha256 !== 'string' ||
      !/^[a-f0-9]{64}$/.test(r.sha256)
    )
      return false;
  }
  if (r.parts === undefined) return true;
  return (
    r.role === 'model' &&
    Array.isArray(r.parts) &&
    r.parts.every((p) => record(p) && isId(p.component) && isId(p.part))
  );
}

// Discard ambiguous IDs instead of letting a later entry silently replace the first.
export function blueprint(o: Obj): Design | undefined {
  const d = profile(o.raw, 'brain:blueprint');
  if (
    !d ||
    !['concept', 'project'].includes(o.type) ||
    typeof d.intent !== 'string' ||
    !text(d.intent)
  )
    return;
  let incomplete = false;
  function rows<T extends Row>(items: unknown, valid: (r: Dict) => boolean): T[] {
    if (items === undefined) return [];
    if (!Array.isArray(items)) {
      incomplete = true;
      return [];
    }
    const seen = new Set<string>(),
      duplicates = new Set<string>();
    for (const row of items)
      if (record(row) && isId(row.id)) {
        if (seen.has(row.id)) duplicates.add(row.id);
        seen.add(row.id);
      }
    const result = items.filter(
      (r) => record(r) && isId(r.id) && !duplicates.has(r.id) && text(r.label) && valid(r),
    );
    if (result.length !== items.length) incomplete = true;
    return result as T[];
  }
  const components = rows<Component>(
    d.components,
    (r) =>
      optional(r.description) && (r.parent === undefined || isId(r.parent)) && ids(r.resources),
  );
  // Iterative traversal also bounds malformed cycles and arbitrarily deep hierarchies.
  const children = new Map<string | undefined, Component[]>();
  for (const c of components) {
    const list = children.get(c.parent) ?? [];
    list.push(c);
    children.set(c.parent, list);
  }
  const stack = [...(children.get(undefined) ?? [])].reverse(),
    ordered: Component[] = [];
  while (stack.length) {
    const item = stack.pop()!;
    ordered.push(item);
    const sub = children.get(item.id) ?? [];
    for (let i = sub.length - 1; i >= 0; i--) stack.push(sub[i]);
  }
  if (ordered.length !== components.length) incomplete = true;
  const componentIds = new Set(ordered.map((c) => c.id));
  const connections = rows<Connection>(
    d.connections,
    (r) =>
      isId(r.from) &&
      isId(r.to) &&
      componentIds.has(r.from) &&
      componentIds.has(r.to) &&
      optional(r.description),
  );
  const specifications = rows<Specification>(
    d.specifications,
    (r) =>
      (r.component === undefined || (isId(r.component) && componentIds.has(r.component))) &&
      (Number.isFinite(r.value) || typeof r.value === 'boolean' || text(r.value)) &&
      (r.unit === undefined || (Number.isFinite(r.value) && text(r.unit))) &&
      ['requirement', 'reported', 'observed', 'estimated', 'adopted'].some((v) => v === r.basis) &&
      optional(r.rationale) &&
      ids(r.evidence),
  );
  const resources = rows<Resource>(d.resources, validResource).map((r) => {
    if (!r.parts) return r;
    const seen = new Set<string>();
    const parts = r.parts.filter(({ component, part }) => {
      const pair = component + ':' + part;
      if (!componentIds.has(component) || seen.has(pair)) return false;
      seen.add(pair);
      return true;
    });
    if (parts.length !== r.parts.length) incomplete = true;
    return { ...r, parts };
  });
  const byId = new Map(resources.map((r) => [r.id, r]));
  const selected = isId(d.primary) ? byId.get(d.primary) : undefined;
  const primary =
    selected && ['drawing', 'diagram', 'model', 'scene'].includes(selected.role)
      ? selected.id
      : undefined;
  if (
    d.primary !== primary ||
    (d.subject !== undefined && !isId(d.subject)) ||
    (!ordered.length && !specifications.length) ||
    components.some((c) => c.resources?.some((id) => !byId.has(id))) ||
    specifications.some((s) => s.evidence?.some((id) => !byId.has(id)))
  )
    incomplete = true;
  return {
    intent: d.intent,
    subject: isId(d.subject) ? d.subject : undefined,
    primary,
    components: ordered,
    connections,
    specifications,
    resources,
    incomplete,
  };
}

// Build the chooser from the blueprint alone. Resolve only the resource opened by the reader.
export function resourceGroups(design: Design, part?: Component) {
  const ids = new Set(part?.resources);
  if (part) {
    for (const spec of design.specifications) {
      if (spec.component === part.id) for (const id of spec.evidence ?? []) ids.add(id);
    }
  }
  const drawings: Resource[] = [],
    models: Resource[] = [],
    documents: Resource[] = [];
  let primary: Resource | undefined;
  for (const r of design.resources) {
    if (part && !ids.has(r.id) && !r.parts?.some((p) => p.component === part.id)) continue;
    if (r.id === design.primary) primary = r;
    if (r.role === 'drawing' || r.role === 'diagram') drawings.push(r);
    else if (r.role === 'model' || r.role === 'scene') {
      if (r !== primary) models.push(r);
    } else documents.push(r);
  }
  // Keep the authored order for previous/next even when the primary is mid-series.
  return { primary, models, drawings, documents };
}

// A single model needs only one action. Keep authored names when choosing among
// models, for scene presets and in the preview itself.
export function shortcutLabel(r: Resource, role: string, singleModel: boolean, start?: string) {
  const title = r.role === 'model' && singleModel ? role : r.label;
  const caption = [start, title !== role && (start || r.role !== 'scene') ? role : undefined]
    .filter(Boolean)
    .join(' · ');
  return { title, caption };
}

export function referenced(b: Brain, o: Obj, id: string) {
  const target = canonical(b, id);
  if (
    !b.invalid &&
    current(b, o) &&
    target &&
    target.id !== o.id &&
    target.status === 'active' &&
    current(b, target) &&
    o.relations.some((e) => e.type === 'references' && canonical(b, e.target)?.id === target.id)
  )
    return target;
}

// Only called for the requested resource. Never follow a pin through a redirect.
export async function resolveResource(b: Brain, o: Obj, r: Resource) {
  const target = referenced(b, o, r.object);
  if (
    !target ||
    target.id !== r.object ||
    target.revision < r.revision ||
    (r.role !== 'model' && target.revision !== r.revision)
  )
    return;
  const obj = await fullObject(b, target);
  if (
    b.invalid ||
    !current(b, obj) ||
    (r.path !== undefined && !obj.content.some((f) => f.path === r.path))
  )
    return;
  switch (r.role) {
    case 'model':
      if (!binding(obj, r.revision) || scene(obj)) return;
      break;
    case 'scene':
      if (!scene(obj) || binding(obj)) return;
      break;
    case 'recipe':
      if (
        !['concept', 'work'].includes(obj.type) ||
        !profile(obj.raw, 'brain:recipe') ||
        !profile(obj.raw, 'brain:procedure')
      )
        return;
      break;
    case 'blueprint':
      if (!blueprint(obj)) return;
      break;
    case 'record':
    case 'decision':
      if (obj.type !== r.role) return;
      break;
  }
  return obj;
}
