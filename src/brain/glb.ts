import { mat4, quat, vec3 } from 'gl-matrix';
import { decode } from './index-cache';
import { arr, dict, list, str, isId, type Dict } from './model';
import { scanJson } from '../core/config-input';

export function check(ok: unknown): asserts ok {
  if (!ok) throw Error('Invalid or unsupported 3D data');
}
export function num(x: unknown) {
  check(typeof x === 'number' && Number.isFinite(x));
  return x;
}
function uint(x: unknown) {
  const n = num(x);
  check(Number.isSafeInteger(n) && n >= 0);
  return n;
}
export function row(a: Dict[], index: unknown) {
  const o = a[uint(index)];
  check(o);
  return o;
}
function vector(v: unknown, defaults: number[]) {
  if (v === undefined) return defaults;
  const a = arr(v).map(num);
  check(a.length === defaults.length);
  return a;
}
export function transform(o: Dict) {
  if (o.matrix !== undefined) return mat4.clone(vector(o.matrix, Array(16).fill(0)) as mat4);
  const q = vector(o.rotation, [0, 0, 0, 1]) as quat;
  check(Math.abs(quat.squaredLength(q) - 1) < 0.001);
  return mat4.fromRotationTranslationScale(
    mat4.create(),
    q,
    vector(o.translation, [0, 0, 0]) as vec3,
    vector(o.scale, [1, 1, 1]) as vec3,
  );
}
export function glb(bytes: Uint8Array) {
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.length),
    word = (i: number) => dv.getUint32(i, true);
  check(
    bytes.length <= 16 * 1024 * 1024 &&
      word(0) === 0x46546c67 &&
      word(4) === 2 &&
      word(8) === bytes.length,
  );
  const end = 20 + word(12);
  check(
    end <= 4 * 1024 * 1024 &&
      end % 4 === 0 &&
      word(16) === 0x4e4f534a &&
      word(end + 4) === 0x004e4942 &&
      end + 8 + word(end) === bytes.length,
  );
  const text = decode(bytes.subarray(20, end));
  check(!scanJson(text));
  const g = dict(JSON.parse(text));
  const bin = bytes.subarray(end + 8),
    buffers = list(g.buffers),
    length = uint(buffers[0].byteLength);
  check(
    dict(g.asset).version === '2.0' &&
      buffers.length === 1 &&
      !('uri' in buffers[0]) &&
      bin.length >= length &&
      bin.length - length <= 3,
  );
  check(
    !list(g.images ?? []).some((i) => 'uri' in i) &&
      !g.skins &&
      !g.textures &&
      arr(g.extensionsRequired ?? []).every((x) =>
        ['KHR_mesh_quantization', 'KHR_materials_variants'].includes(str(x)),
      ),
  );
  const views = list(g.bufferViews),
    accessors = list(g.accessors),
    nodes = list(g.nodes),
    meshes = list(g.meshes),
    materials = list(g.materials ?? []),
    animations = list(g.animations ?? []);
  const raw = new DataView(bin.buffer, bin.byteOffset, bin.length);
  function attr(i: unknown, size: number) {
    const a = row(accessors, i),
      v = row(views, a.bufferView),
      type = uint(a.componentType),
      norm = a.normalized === true;
    const width = ({ 5120: 1, 5121: 1, 5122: 2, 5123: 2, 5125: 4, 5126: 4 } as Record<number, number>)[
      type
    ];
    const start = uint(v.byteOffset ?? 0),
      offset = start + uint(a.byteOffset ?? 0),
      stride = uint(v.byteStride ?? size * width),
      count = uint(a.count);
    check(
      !a.sparse &&
        v.buffer === 0 &&
        width &&
        a.type === (size === 1 ? 'SCALAR' : 'VEC' + size) &&
        count > 0 &&
        stride >= size * width &&
        stride <= 252 &&
        stride % width === 0 &&
        offset % width === 0,
    );
    check(
      offset + (count - 1) * stride + size * width <= start + uint(v.byteLength) &&
        start + uint(v.byteLength) <= length,
    );
    function get(k: number, j = 0) {
      check(k >= 0 && k < count && j >= 0 && j < size);
      const p = offset + k * stride + j * width;
      const x =
        type === 5126
          ? raw.getFloat32(p, true)
          : type === 5125
            ? raw.getUint32(p, true)
            : type === 5120
              ? raw.getInt8(p)
              : type === 5121
                ? raw.getUint8(p)
                : type === 5122
                  ? raw.getInt16(p, true)
                  : raw.getUint16(p, true);
      return norm
        ? Math.max(
            -1,
            x / ({ 5120: 127, 5121: 255, 5122: 32767, 5123: 65535 } as Record<number, number>)[type],
          )
        : num(x);
    }
    return { offset, stride, type, count, norm, width, get };
  }
  function primitive(p: Dict) {
    const attrs = dict(p.attributes),
      pos = attr(attrs.POSITION, 3),
      normal = attrs.NORMAL === undefined ? null : attr(attrs.NORMAL, 3);
    const idx = p.indices === undefined ? null : attr(p.indices, 1);
    check(
      (p.mode ?? 4) === 4 &&
        !p.targets &&
        pos.type !== 5125 &&
        (!normal || (normal.type !== 5125 && normal.count === pos.count)),
    );
    if (idx) check(!idx.norm && [5121, 5123, 5125].includes(idx.type) && idx.stride === idx.width);
    function color(variant?: number) {
      const ext = dict(p.extensions ?? {}).KHR_materials_variants;
      const choice =
        ext && variant !== undefined
          ? list(dict(ext).mappings).find((m) => arr(m.variants).includes(variant))
          : undefined;
      const id = choice?.material ?? p.material;
      const m = id === undefined ? {} : row(materials, id),
        pbr = dict(m.pbrMetallicRoughness ?? {});
      const rgba = vector(pbr.baseColorFactor, [1, 1, 1, 1]);
      if (m.alphaMode !== 'BLEND') rgba[3] = 1;
      return rgba;
    }
    return { pos, normal, idx, color };
  }
  const order: { i: number; parent: number }[] = [],
    seen = new Set<number>(),
    keys = new Set<string>();
  const draws: { i: number; key: string; mesh: ReturnType<typeof primitive> }[] = [];
  let cost = 0;
  function visit(id: unknown, parent = -1, depth = 0) {
    const i = uint(id),
      node = row(nodes, i);
    check(!seen.has(i) && depth < 64 && seen.size < 12000);
    seen.add(i);
    order.push({ i, parent });
    if (node.mesh !== undefined) {
      const key = dict(node.extras ?? {}).brainNodeId;
      if (key !== undefined) {
        check(isId(key) && !keys.has(key));
        keys.add(key);
      }
      for (const p of list(row(meshes, node.mesh).primitives)) {
        const mesh = primitive(p),
          { pos, idx } = mesh;
        cost += idx?.count ?? pos.count;
        check(cost <= 6000000 && draws.length < 5000);
        if (idx) for (let k = 0; k < idx.count; k++) check(idx.get(k) < pos.count);
        draws.push({ i, key: key ?? '', mesh });
      }
    }
    for (const child of arr(node.children ?? [])) visit(child, i, depth + 1);
  }
  for (const root of arr(row(list(g.scenes), g.scene).nodes)) visit(root);
  check(draws.length);
  const base = nodes.map(transform);
  function world(placement: mat4, times: Map<number, number>) {
    const edits = new Map<number, Dict>();
    let budget = 2048;
    for (const [index, time] of times) {
      const a = row(animations, index),
        samplers = list(a.samplers);
      for (const channel of list(a.channels)) {
        check(--budget >= 0);
        const t = dict(channel.target),
          i = uint(t.node),
          path = str(t.path),
          s = row(samplers, channel.sampler);
        check(
          seen.has(i) &&
            !nodes[i].matrix &&
            ['rotation', 'scale', 'translation'].includes(path) &&
            ['STEP', 'LINEAR'].includes(str(s.interpolation ?? 'LINEAR')),
        );
        const size = path === 'rotation' ? 4 : 3,
          input = attr(s.input, 1),
          out = attr(s.output, size);
        check(input.count === out.count && input.count <= 65536);
        let lo = 0,
          hi = input.count - 1;
        while (hi - lo > 1) {
          const mid = (lo + hi) >> 1;
          if (input.get(mid) <= time) lo = mid;
          else hi = mid;
        }
        const a0 = input.get(lo),
          a1 = input.get(hi);
        const f =
          hi === lo
            ? 0
            : time >= a1
              ? 1
              : s.interpolation === 'STEP'
                ? 0
                : Math.max(0, (time - a0) / (a1 - a0));
        const sample = (n: number) => Array.from({ length: size }, (_, j) => out.get(n, j));
        const x = sample(lo),
          y = sample(hi),
          edit = edits.get(i) ?? {};
        check(!Object.hasOwn(edit, path));
        edit[path] =
          size === 4
            ? Array.from(
                quat.normalize(quat.create(), quat.slerp(quat.create(), x as quat, y as quat, f)),
              )
            : x.map((v, j) => v + (y[j] - v) * f);
        edits.set(i, edit);
      }
    }
    const matrices: mat4[] = [];
    for (const { i, parent } of order) {
      const m = edits.has(i) ? transform({ ...nodes[i], ...edits.get(i) }) : base[i];
      matrices[i] = mat4.multiply(mat4.create(), parent === -1 ? placement : matrices[parent], m);
    }
    return matrices;
  }
  return { bin, keys, draws, world, materials };
}
export type Geometry = ReturnType<typeof glb>;
