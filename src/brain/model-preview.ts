import { mat4 } from 'gl-matrix';
import { check, glb, num, transform, type Geometry } from './glb';
import { profile, record } from './graph-profiles';
import { sha256 } from './hash';
import { objectPath } from './storage';
import { decode, exactBytes } from './index-cache';
import type { ModelFilePin } from './recipe-pin';
import {
  arr,
  canonical,
  current,
  dict,
  fullObject,
  isId,
  list,
  parse,
  str,
  type Brain,
  type Dict,
  type Obj,
} from './model';

export function binding(o: Obj, revision = o.revision) {
  const p = o.raw.profiles;
  if (o.type !== 'asset' || !record(p)) return;
  const m = p['brain:model-3d'];
  if (!record(m) || m.version !== 2 || !record(m.data)) return;
  if (revision === o.revision) return m.data;
  if (Number.isSafeInteger(revision) && revision > 0 && revision < o.revision) {
    const matches = list(m.data.previous ?? []).filter((x) => x.revision === revision);
    if (matches.length === 1 && record(matches[0].binding)) return matches[0].binding;
  }
}
export function scene(o: Obj) {
  return o.type === 'asset' ? profile(o.raw, 'brain:scene-3d') : undefined;
}
export type Part = { id: string; label: string; parent?: string; links: Obj[] };
export type Mapping = {
  parts: Part[];
  owners: Map<string, string>;
  groups: { id: string; label: string; parts: string[]; visible: boolean }[];
};
export function mapping(b: Brain, o: Obj, geometry: Geometry, d: Dict, map: Dict): Mapping {
  check(map.version === 1 && map.modelSha256 === d.sha256);
  const ids = new Set<string>(),
    owners = new Map<string, string>();
  const parts = list(map.parts).map((p) => {
    check(isId(p.id) && !ids.has(p.id));
    ids.add(p.id);
    for (const key of arr(p.nodes ?? [])) {
      check(isId(key) && geometry.keys.has(key) && !owners.has(key));
      owners.set(key, p.id);
    }
    const links: Obj[] = [];
    for (const link of list(p.links ?? [])) {
      const target = canonical(b, str(link.target));
      if (
        target &&
        target.status === 'active' &&
        o.relations.some((r) => r.type === link.type && canonical(b, r.target) === target)
      )
        links.push(target);
    }
    return {
      id: p.id,
      label: str(p.label),
      parent: p.parent === undefined ? undefined : str(p.parent),
      links,
    };
  });
  const parents = new Map(parts.map((p) => [p.id, p.parent]));
  const nonLeaves = new Set(parents.values()),
    bound = new Set(owners.values());
  for (const part of parts) {
    check(nonLeaves.has(part.id) || bound.has(part.id));
    let id = part.parent,
      n = 0;
    while (id !== undefined) {
      check(++n <= 64 && ids.has(id));
      id = parents.get(id);
    }
  }
  const groupIds = new Set<string>();
  const groups = list(map.groups ?? []).map((g) => {
    check(isId(g.id) && !groupIds.has(g.id));
    groupIds.add(g.id);
    const members = arr(g.parts).map(str);
    check(members.length && members.every((k) => ids.has(k)));
    return { id: g.id, label: str(g.label), parts: members, visible: g.visible !== false };
  });
  return { parts, owners, groups };
}
export type Pose = { values: Map<string, number>; visible: Map<string, boolean>; variant?: string };
export type Placement = {
  path: string;
  object: Obj;
  geometry: Geometry;
  transform: mat4;
  map: Mapping;
  controls: Dict[];
  variants: Dict[];
  binding: Dict;
  initial: Pose;
  pose?: Dict;
};
export function state(p: Placement, settings: Pose) {
  const times = new Map<number, number>();
  function animate(id: unknown, time: number) {
    const a = list(p.binding.animations ?? []).find((v) => v.id === id);
    check(a && !times.has(num(a.index)));
    times.set(num(a.index), time);
  }
  if (p.pose) animate(p.pose.animation, num(p.pose.seconds));
  else
    for (const c of p.controls) {
      const v = settings.values.get(str(c.id)) ?? num(c.default),
        lo = num(c.min),
        hi = num(c.max);
      check(hi > lo && v >= lo && v <= hi);
      animate(c.animation, num(c.start) + ((num(c.end) - num(c.start)) * (v - lo)) / (hi - lo));
    }
  const variant =
    settings.variant === undefined
      ? undefined
      : num(p.variants.find((v) => v.id === settings.variant)?.index);
  const hidden = new Set(
    p.map.groups.filter((g) => !(settings.visible.get(g.id) ?? g.visible)).flatMap((g) => g.parts),
  );
  const parent = new Map(p.map.parts.map((x) => [x.id, x.parent]));
  const contains = (id: string | undefined, test: (s: string) => boolean) => {
    while (id !== undefined) {
      if (test(id)) return true;
      id = parent.get(id);
    }
    return false;
  };
  return {
    variant,
    world: p.geometry.world(p.transform, times),
    visible: (key: string, solo?: string) => {
      const id = p.map.owners.get(key);
      return !contains(id, (s) => hidden.has(s)) && (!solo || contains(id, (s) => s === solo));
    },
  };
}

export async function loadPreview(
  b: Brain,
  root: Obj,
  signal: AbortSignal,
  revision = root.revision,
  pin?: ModelFilePin,
) {
  const placements: Placement[] = [],
    cache = new Map<string, { geometry: Geometry; map: Mapping; mapFailed: boolean }>();
  const totalLimit = 24 * 1024 * 1024;
  let partial = false,
    badMap = false,
    bytes = 0,
    attempts = 0,
    draws = 0;
  function live() {
    check(!signal.aborted && !b.invalid && !b.source.modelSession?.aborted);
  }
  async function visit(meta: Obj, item: Dict, path: string, parent: mat4, ancestors: string[]) {
    live();
    check(
      ++attempts <= 32 &&
        ancestors.length < 8 &&
        !ancestors.includes(meta.id) &&
        meta.status === 'active' &&
        current(b, meta),
    );
    const o = await fullObject(b, meta);
    live();
    const version = num(item.revision),
      matrix = mat4.multiply(mat4.create(), parent, transform(item)),
      s = scene(o);
    if (pin) check(!s && pin.object === o.id && pin.revision === version);
    if (s) {
      check(version === o.revision && !binding(o));
      const entries = list(s.instances);
      check(new Set(entries.map((x) => x.id)).size === entries.length);
      check(entries.length <= 32);
      for (const child of entries) {
        try {
          check(
            isId(child.id) &&
              o.relations.some((r) => r.type === 'depends_on' && r.target === child.object),
          );
          const target = b.objects.get(str(child.object));
          check(target);
          await visit(target, child, path + '/' + child.id, matrix, [...ancestors, o.id]);
        } catch {
          live();
          partial = true;
        }
      }
      return;
    }
    const d = binding(o, version);
    check(d);
    if (pin) {
      check(typeof pin.path === 'string' && pin.path.length > 0);
      check(pin.path === d.model ? pin.sha256 === d.sha256 : pin.path === d.parts);
    }
    const key = o.id + '@' + version;
    let result = cache.get(key);
    if (!result) {
      const path = str(d.model);
      check(
        o.content.some(
          (c) => c.path === path && c.role === 'primary' && c.media_type === 'model/gltf-binary',
        ),
      );
      const file = objectPath(b, o.id, path);
      check(bytes < totalLimit);
      const raw = b.source.readModel
        ? await b.source.readModel(file, signal, totalLimit - bytes)
        : await exactBytes(b.source, file);
      live();
      bytes += raw.length;
      check(bytes <= totalLimit && raw.length <= 16 * 1024 * 1024 && sha256(raw) === d.sha256);
      const geometry = glb(raw);
      let mapFailed = false;
      let map: Mapping = { parts: [], owners: new Map(), groups: [] };
      if (d.parts !== undefined) {
        try {
          check(
            o.content.some(
              (c) =>
                c.role === 'attachment' &&
                c.path === d.parts &&
                c.media_type === 'application/json',
            ),
          );
          const data = await exactBytes(b.source, objectPath(b, o.id, str(d.parts)));
          live();
          if (pin && pin.path === d.parts) check(sha256(data) === pin.sha256);
          map = mapping(b, o, geometry, d, parse(decode(data)));
        } catch (error) {
          // Geometry alone is not a successful preview of a pinned part map.
          if (pin && pin.path === d.parts) throw error;
          mapFailed = true;
          badMap = true;
        }
        live();
      }
      result = { geometry, map, mapFailed };
      cache.set(key, result);
    }
    const controls = list(d.controls ?? []),
      variants = list(d.variants ?? []);
    const initial: Pose = {
      values: new Map(Object.entries(dict(item.controls ?? {})).map(([k, v]) => [k, num(v)])),
      visible: new Map(
        Object.entries(dict(item.visibility ?? {})).map(([k, v]) => {
          check(typeof v === 'boolean');
          return [k, v];
        }),
      ),
      variant: item.variant === undefined ? undefined : str(item.variant),
    };
    check(!item.pose || !item.controls);
    check([...initial.values.keys()].every((id) => controls.some((c) => c.id === id)));
    if (!result.mapFailed)
      check([...initial.visible.keys()].every((id) => result.map.groups.some((g) => g.id === id)));
    const placement = {
      ...result,
      path,
      object: o,
      transform: matrix,
      binding: d,
      initial,
      controls,
      variants,
      pose: item.pose === undefined ? undefined : dict(item.pose),
    };
    check(draws + result.geometry.draws.length <= 6000);
    state(placement, initial);
    draws += result.geometry.draws.length;
    placements.push(placement);
  }
  await visit(root, { revision }, root.id, mat4.create(), []);
  live();
  check(placements.length);
  const rootScene = scene(await fullObject(b, root));
  live();
  const lens = rootScene?.camera;
  const camera = record(lens) ? { matrix: transform(lens), fov: num(lens.yfov) } : undefined;
  if (camera) check(camera.fov > 0 && camera.fov < Math.PI);
  const lights = list(rootScene?.lights ?? []);
  const strongest = lights.sort((a, b) => num(b.lux) - num(a.lux))[0];
  const light = strongest
    ? {
        matrix: transform(strongest),
        lux: num(strongest.lux),
        color: arr(strongest.color ?? [1, 1, 1]).map(num),
      }
    : undefined;
  if (light) check(light.color.length === 3 && light.lux >= 0);
  return { placements, partial, badMap, camera, light };
}
export type Preview = Awaited<ReturnType<typeof loadPreview>>;
