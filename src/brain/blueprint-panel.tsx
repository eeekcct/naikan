import { useEffect, useMemo, useState } from 'react';
import { Text, View } from 'react-native';
import { blueprint, referenced, resolveResource, type Design, type Resource } from './blueprint';
import { Pill, useLabel, wrap } from './controls';
import { QuietRow, useColors } from './design';
import { canPreviewImage, isPreviewImage } from './media';
import { PngImage } from './media-views';
import { current, type Brain, type Obj } from './model';
import { ModelPreview } from './model-panel';
import { useOpenObject } from './tab-history-context';

type Props = { b: Brain; o: Obj };
function ResourceView({
  b,
  o,
  design,
  resource: r,
  component,
}: Props & {
  design: Design;
  resource: Resource;
  component?: string;
}) {
  const c = useColors(),
    l = useLabel(),
    open = useOpenObject();
  const [target, set] = useState<Obj | null>();
  useEffect(() => {
    let live = true;
    resolveResource(b, o, r).then(
      (obj) => {
        if (live) set(obj ?? null);
      },
      () => {
        if (live) set(null);
      },
    );
    return () => {
      live = false;
    };
  }, [b, o, r]);
  if (target === undefined)
    return <Text style={{ color: c.muted }}>{l('Checking revision…', '指定版を照合中…')}</Text>;
  if (!target || b.invalid)
    return (
      <Text style={{ color: c.muted }}>
        {l('Cannot verify this revision or role.', '指定版または資料の種類を確認できません。')}
      </Text>
    );
  if (r.role === 'model' || r.role === 'scene') {
    const components = new Map(design.components.map((item) => [item.id, item]));
    const links = r.parts?.flatMap((p) => {
      const item = components.get(p.component);
      return item ? [{ ...p, label: item.label, description: item.description }] : [];
    });
    return <ModelPreview b={b} o={target} revision={r.revision} links={links} focus={component} />;
  }
  if (r.path) {
    const file = target.content.find((f) => f.path === r.path);
    if (!file || !isPreviewImage(file) || !canPreviewImage(b)) {
      return (
        <Text selectable style={{ color: c.muted }}>
          {r.path} ·{' '}
          {l(
            'Preview unavailable for this source or format. File not verified.',
            'この接続先または形式ではプレビューできません。ファイルは未照合です。',
          )}
        </Text>
      );
    }
    return <PngImage b={b} o={target} c={file} expectedHash={r.sha256} />;
  }
  return (
    <QuietRow
      label={target.title}
      detail={l('Open object', '詳細を開く')}
      onPress={() => open(target.id)}
    />
  );
}

export function BlueprintPanel({ b, o }: Props) {
  const c = useColors(),
    l = useLabel(),
    open = useOpenObject();
  const design = useMemo(() => blueprint(o), [o]);
  const [component, select] = useState<string>(),
    [active, show] = useState<string>(),
    [expanded, toggle] = useState(false);
  if (!design || !current(b, o) || o.status !== 'active' || b.invalid) return null;
  const components = new Map(design.components.map((item) => [item.id, item]));
  const part = component ? components.get(component) : undefined;
  const subject = design.subject ? referenced(b, o, design.subject) : undefined;
  const resources = new Map(design.resources.map((r) => [r.id, r]));
  const selected = active ? resources.get(active) : undefined;
  const specs = design.specifications.filter((s) => !component || s.component === component);
  const connections = design.connections.filter(
    (e) => !component || e.from === component || e.to === component,
  );
  const basis = {
    reported: l('Reported', '資料値'),
    estimated: l('Estimated', '推定値'),
    adopted: l('Adopted', '採用値'),
    observed: l('Observed', '観測値'),
    requirement: l('Requirement', '要件'),
  };
  const roles = {
    model: l('3D model', '3D模型'),
    scene: l('3D scene', '3D配置'),
    drawing: l('Drawing', '図面'),
    diagram: l('Diagram', '構成図'),
    recipe: l('Recipe', 'レシピ'),
    source: l('Source', '原本'),
    record: l('Record', '記録'),
    material: l('Material', '素材'),
    blueprint: l('Blueprint', '設計図'),
    decision: l('Decision', '判断'),
    reference: l('Reference', '参考資料'),
  };
  const heading = (title: string) => (
    <Text accessibilityRole="header" style={{ color: c.fg, fontSize: 17, fontWeight: '600' }}>
      {title}
    </Text>
  );
  const linked = new Set([...(part?.resources ?? []), ...specs.flatMap((s) => s.evidence ?? [])]);
  const picks = design.resources.filter((r) =>
    part
      ? linked.has(r.id) || r.parts?.some((p) => p.component === component)
      : r.id === design.primary || r.role === 'model' || r.role === 'scene',
  );
  const primary = design.primary ? resources.get(design.primary) : undefined;
  if (primary && picks.includes(primary)) picks.unshift(...picks.splice(picks.indexOf(primary), 1));
  const more = design.resources.filter((r) => !picks.includes(r));
  function button(r: Resource) {
    const title =
      (r.id === primary?.id
        ? l('Main view · ', '主図 · ')
        : r.role === 'model' || r.role === 'scene'
          ? '3D · '
          : '') + r.label;
    return (
      <Pill
        key={r.id}
        title={title}
        active={r.id === active}
        press={() => show(active === r.id ? undefined : r.id)}
      />
    );
  }
  function choose(id?: string) {
    select(id);
    show(undefined);
    toggle(false);
  }
  return (
    <View style={{ gap: 12 }}>
      {heading(l('Blueprint', '設計図'))}
      <Text style={{ color: c.fg, lineHeight: 22 }}>{design.intent}</Text>
      {design.incomplete ? (
        <Text style={{ color: c.muted }}>
          {l('Some design entries are unavailable.', '設計の一部を確認できません。')}
        </Text>
      ) : null}
      {design.components.length ? (
        <View style={wrap}>
          <Pill title={l('Overview', '全体')} active={!component} press={() => choose()} />
          {design.components.map((item) => (
            <Pill
              key={item.id}
              title={item.label}
              active={component === item.id}
              press={() => choose(item.id === component ? undefined : item.id)}
            />
          ))}
        </View>
      ) : null}
      {part?.parent ? (
        <Text style={{ color: c.muted }}>
          {components.get(part.parent)?.label} › {part.label}
        </Text>
      ) : null}
      {part?.description ? <Text style={{ color: c.fg }}>{part.description}</Text> : null}
      {design.resources.length ? (
        <View style={wrap}>
          {picks.map(button)}
          {more.length ? (
            <Pill
              title={
                expanded
                  ? l('Less', '閉じる')
                  : l('All resources', '図面・関連資料') + ' (' + more.length + ')'
              }
              press={() => toggle(!expanded)}
            />
          ) : null}
        </View>
      ) : null}
      {expanded ? <View style={wrap}>{more.map(button)}</View> : null}
      {selected ? (
        <View style={{ gap: 8 }}>
          <Text style={{ color: c.muted }}>
            {roles[selected.role]} · {selected.label} · r{selected.revision}
          </Text>
          <ResourceView
            key={selected.id}
            b={b}
            o={o}
            resource={selected}
            design={design}
            component={component}
          />
          <Pill title={l('Close preview', 'プレビューを閉じる')} press={() => show(undefined)} />
        </View>
      ) : null}
      {specs.length ? heading(l('Specifications', '仕様')) : null}
      {specs.map((s) => (
        <View key={s.id} style={{ borderTopWidth: 1, borderColor: c.line, paddingTop: 8, gap: 4 }}>
          <Text style={{ color: c.muted }}>
            {[s.component ? components.get(s.component)?.label : undefined, s.label, basis[s.basis]]
              .filter(Boolean)
              .join(' · ')}
          </Text>
          <Text selectable style={{ color: c.fg, fontSize: 18, fontWeight: '600' }}>
            {String(s.value)}
            {s.unit ? ' ' + s.unit : ''}
          </Text>
          {s.rationale ? <Text style={{ color: c.fg, lineHeight: 21 }}>{s.rationale}</Text> : null}
          {s.evidence?.length ? (
            <Text style={{ color: c.muted, fontSize: 13 }}>
              {l('Evidence', '根拠')} ·{' '}
              {s.evidence.map((id) => resources.get(id)?.label ?? id).join(' · ')}
            </Text>
          ) : null}
        </View>
      ))}
      {connections.length ? heading(l('Connections', '接続関係')) : null}
      {connections.map((e) => (
        <View key={e.id} style={{ gap: 4 }}>
          <Text style={{ color: c.muted }}>
            {components.get(e.from)?.label} → {components.get(e.to)?.label}
          </Text>
          <Text style={{ color: c.fg }}>
            {e.label}
            {e.description ? ' · ' + e.description : ''}
          </Text>
        </View>
      ))}
      {subject ? (
        <QuietRow
          label={subject.title}
          detail={l('Subject', '設計対象')}
          onPress={() => open(subject.id)}
        />
      ) : design.subject ? (
        <Text style={{ color: c.muted }}>
          {l('Subject unavailable', '設計対象を確認できません。')}
        </Text>
      ) : null}
    </View>
  );
}
