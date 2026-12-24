import { useEffect, useMemo, useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import {
  blueprint,
  referenced,
  resolveResource,
  resourceGroups,
  shortcutLabel,
  type Design,
  type Resource,
} from './blueprint';
import { Icon, Pill, Sheet, useLabel, wrap } from './controls';
import { Glyph, QuietRow, useColors } from './design';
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
    [menu, browse] = useState<'parts' | 'drawings' | 'documents'>();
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
    model: l('3D model', '3Dモデル'),
    scene: l('3D scene', '3Dシーン'),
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
  const { primary, models, drawings, documents } = resourceGroups(design, part);
  const singleModel = design.resources.filter((r) => r.role === 'model').length === 1;
  const at = drawings.findIndex((r) => r === selected);
  const sameDrawingRole = drawings.every((r) => r.role === drawings[0].role);
  const titles = {
    parts: l('Browse by component', '部位・構成から探す'),
    drawings: l('Drawings and diagrams', '図面一覧'),
    documents: l('Related resources', '関連資料'),
  };
  function choose(id?: string) {
    select(id);
    show(undefined);
    browse(undefined);
  }
  function preview(r: Resource) {
    browse(undefined);
    show(r.id);
  }
  function shortcut(r: Resource) {
    const main = r === primary;
    const color = main ? c.onAccent : c.fg;
    const { title, caption } = shortcutLabel(
      r,
      roles[r.role],
      singleModel,
      main ? l('Start here', 'まずはここから') : undefined,
    );
    return (
      <Pressable
        key={r.id}
        accessibilityRole="button"
        accessibilityLabel={[caption, title].filter(Boolean).join(' · ')}
        onPress={() => preview(r)}
        style={({ pressed }) => ({
          flexDirection: 'row',
          alignItems: 'center',
          gap: 6,
          borderRadius: 14,
          backgroundColor: main ? c.accent : c.fill,
          padding: 14,
          opacity: pressed ? 0.7 : 1,
          ...(!main && { flexGrow: 1, flexBasis: 140 }),
        })}
      >
        <View style={{ flex: 1, gap: 4 }}>
          {caption ? (
            <Text style={{ color: main ? color : c.muted, fontSize: 12 }}>{caption}</Text>
          ) : null}
          <Text style={{ color, fontSize: main ? 18 : 16, fontWeight: '600' }}>{title}</Text>
        </View>
        <Glyph name="chevron" color={color} size={18} />
      </Pressable>
    );
  }
  function row(r: Resource) {
    const detail = (r === primary ? l('Main view · ', '主図 · ') : '') + roles[r.role];
    return (
      <QuietRow
        key={r.id}
        label={r.label}
        detail={
          menu === 'drawings' && sameDrawingRole
            ? r === primary
              ? l('Main view', '主図')
              : undefined
            : detail
        }
        accessibilityLabel={r.label + ' · ' + detail}
        onPress={() => preview(r)}
      />
    );
  }
  return (
    <View style={{ gap: 12 }}>
      {heading(l('Blueprint', '設計図'))}
      {design.incomplete ? (
        <Text style={{ color: c.muted }}>
          {l('Some design entries are unavailable.', '設計の一部を確認できません。')}
        </Text>
      ) : null}
      {part ? (
        <View style={{ gap: 6 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
            <Text style={{ flex: 1, color: c.fg, fontWeight: '600', fontSize: 16 }}>
              {part.parent ? components.get(part.parent)?.label + ' › ' : ''}
              {part.label}
            </Text>
            <Pill title={l('Overview', '全体に戻る')} press={() => choose()} />
          </View>
          {part.description ? <Text style={{ color: c.fg }}>{part.description}</Text> : null}
        </View>
      ) : null}
      {selected ? (
        <View style={{ gap: 8 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
            <View style={{ flex: 1, gap: 2 }}>
              <Text style={{ color: c.muted, fontSize: 12 }}>
                {selected.label === roles[selected.role] ? '' : roles[selected.role] + ' · '}r
                {selected.revision}
                {at >= 0 && drawings.length > 1 ? '　' + (at + 1) + ' / ' + drawings.length : ''}
              </Text>
              {heading(selected.label)}
            </View>
            <Icon
              name="close"
              label={l('Close preview', 'プレビューを閉じる')}
              press={() => show(undefined)}
            />
          </View>
          <ResourceView
            key={selected.id}
            b={b}
            o={o}
            resource={selected}
            design={design}
            component={component}
          />
          {at >= 0 && drawings.length > 1 ? (
            <View style={{ ...wrap, justifyContent: 'space-between' }}>
              {at > 0 ? (
                <Pill
                  title={l('Previous drawing', '前の図')}
                  press={() => preview(drawings[at - 1])}
                />
              ) : null}
              <Pill title={titles.drawings} press={() => browse('drawings')} />
              {at + 1 < drawings.length ? (
                <Pill title={l('Next drawing', '次の図')} press={() => preview(drawings[at + 1])} />
              ) : null}
            </View>
          ) : null}
        </View>
      ) : (
        <>
          {primary ? shortcut(primary) : null}
          {models.length ? (
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
              {models.map(shortcut)}
            </View>
          ) : null}
          <View>
            {drawings.length > 1 ? (
              <QuietRow
                icon="grid"
                label={titles.drawings + ' (' + drawings.length + ')'}
                detail={
                  part && drawings.length <= 3
                    ? drawings.map((r) => r.label).join(' · ')
                    : undefined
                }
                onPress={() => browse('drawings')}
              />
            ) : drawings.length && drawings[0] !== primary ? (
              row(drawings[0])
            ) : null}
            {design.components.length ? (
              <QuietRow
                icon="layers"
                label={titles.parts + ' (' + design.components.length + ')'}
                onPress={() => browse('parts')}
              />
            ) : null}
            {documents.length > 1 ? (
              <QuietRow
                icon="document"
                label={titles.documents + ' (' + documents.length + ')'}
                detail={[...new Set(documents.map((r) => roles[r.role]))].join(' · ')}
                onPress={() => browse('documents')}
              />
            ) : documents.length ? (
              row(documents[0])
            ) : null}
          </View>
        </>
      )}
      {menu ? (
        <Sheet title={titles[menu]} close={() => browse(undefined)}>
          {menu === 'parts'
            ? design.components.map((item) => (
                <QuietRow
                  key={item.id}
                  label={item.label}
                  detail={item.parent ? components.get(item.parent)?.label : undefined}
                  onPress={() => choose(item.id)}
                />
              ))
            : (menu === 'drawings' ? drawings : documents).map(row)}
        </Sheet>
      ) : null}
      {!part ? <Text style={{ color: c.fg, lineHeight: 22 }}>{design.intent}</Text> : null}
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
