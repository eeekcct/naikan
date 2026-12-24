import { canonical, current, isId, type Brain, type Dict, type Obj } from './model';

export type ModelFilePin = { object: string; revision: number; path: string; sha256: string };

// The index lists files but omits model history. Only offer to check a plausible
// retained file here. Verify its exact binding and bytes when the reader taps.
function candidate(target: Obj, f: Dict): f is ModelFilePin {
  if (
    target.type !== 'asset' ||
    f.object !== target.id ||
    typeof f.revision !== 'number' ||
    typeof f.sha256 !== 'string' ||
    !/^[a-f0-9]{64}$/.test(f.sha256)
  )
    return false;
  const model = (c: Obj['content'][number]) =>
    c.role === 'primary' && c.media_type === 'model/gltf-binary';
  const file = target.content.find((c) => c.path === f.path);
  return (
    !!file &&
    (model(file) ||
      (file.role === 'attachment' &&
        file.media_type === 'application/json' &&
        target.content.some(model)))
  );
}

export function recipeLink(b: Brain, o: Obj, f: Dict, edge: 'depends_on' | 'references') {
  if (
    b.invalid ||
    !current(b, o) ||
    !isId(f.object) ||
    typeof f.revision !== 'number' ||
    !Number.isSafeInteger(f.revision) ||
    f.revision < 1
  )
    return;
  // Relations may use aliases, but a historical identity must never be redirected.
  const target = b.objects.get(f.object);
  if (
    !target ||
    target.status !== 'active' ||
    !current(b, target) ||
    !o.relations.some((r) => r.type === edge && canonical(b, r.target) === target)
  )
    return;
  if (target.revision === f.revision) return { target, pin: undefined };
  if (target.revision > f.revision && candidate(target, f)) return { target, pin: f };
}
