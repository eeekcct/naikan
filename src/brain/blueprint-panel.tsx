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
import { documentTypes } from './blueprint-document';
import { BlueprintDocument } from './blueprint-document-panel';
import { Icon, Pill, useLabel, wrap } from './controls';
import { Glyph, QuietRow, useColors } from './design';
import { fabrication, planInputs, relatedRecords, type Fabrication } from './fabrication';
import { DesignMenu, FabricationDetails } from './fabrication-panel';
import { record } from './graph-profiles';
import { canPreviewImage, isPreviewImage } from './media';
import { PngImage } from './media-views';
import { current, type Brain, type Obj } from './model';
import { ModelPreview } from './model-panel';
import { RecipePanel } from './recipe-panel';
import { useOpenObject } from './tab-history-context';
import { Note, Pager } from './viewer-controls';
import { pageSlice } from './viewer-model';

type Props = { b: Brain; o: Obj };
function ResourceView({
  b,
  o,
  design,
  resource: r,
  component,
  build,
}: Props & {
  design: Design;
  resource: Resource;
  component?: string;
  build?: Fabrication;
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
    if (file && documentTypes.has(file.media_type.toLowerCase()))
      return <BlueprintDocument b={b} o={target} resource={r} />;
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
  if (r === build?.plan) {
    const inputs = planInputs(b, build, target);
    return (
      <>
        <Note>
          {inputs
            ? l(
                'Input references match. Open each document to verify it.',
                '入力の指定が一致しました。資料の内容は開いたときに照合します。',
              )
            : l(
                'Could not match all inputs. Check the plan before use.',
                '入力の指定を照合できません。使用前に製作計画を確認してください。',
              )}
        </Note>
        <RecipePanel
          key={target.id}
          b={b}
          o={target}
          inline
          renderInput={(id) => {
            const file = inputs?.get(id);
            return file ? (
              <ResourceView key={file.id} b={b} o={o} design={design} resource={file} />
            ) : null;
          }}
        />
      </>
    );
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
  const build = useMemo(() => design && fabrication(o, design), [design, o]);
  const records = useMemo(() => (build && !b.invalid ? relatedRecords(b, o) : []), [b, o, build]);
  const [component, select] = useState<string>(),
    [active, show] = useState<string>(),
    [menu, browse] = useState<'parts' | 'drawings' | 'documents' | 'files' | 'records'>(),
    [specPage, setSpecPage] = useState(0);
  if (!design || !current(b, o) || o.status !== 'active' || b.invalid) return null;
  const components = new Map(design.components.map((item) => [item.id, item]));
  const part = component ? components.get(component) : undefined;
  const subject = design.subject ? referenced(b, o, design.subject) : undefined;
  const resources = new Map(design.resources.map((r) => [r.id, r]));
  const selected = active ? resources.get(active) : undefined;
  const material = component ? build?.parts.get(component) : undefined;
  const children =
    build && part && !material
      ? design.components.filter((item) => item.parent === part.id)
      : undefined;
  const dimensions = new Set(material?.dimensions);
  const specs = design.specifications.filter(
    (s) => !component || s.component === component || dimensions.has(s.id),
  );
  const specList = pageSlice(specs, specPage, 16);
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
  const { primary, models, drawings, documents: related } = resourceGroups(design, part);
  const required = new Set(build?.files);
  const relevant = new Set(related);
  const files = build?.files.filter((r) => r.role !== 'drawing' && r.role !== 'diagram') ?? [];
  if (part) {
    files.sort((a, b) => Number(relevant.has(b)) - Number(relevant.has(a)));
  }
  const documents = related.filter((r) => !required.has(r) && r !== build?.plan);
  const singleModel = design.resources.filter((r) => r.role === 'model').length === 1;
  const at = drawings.findIndex((r) => r === selected);
  const sameDrawingRole = drawings.every((r) => r.role === drawings[0].role);
  const titles = {
    parts: children
      ? l('Parts in this group', 'この部位の構成・寸法')
      : build
        ? l('Parts and dimensions', '部品表・寸法')
        : l('Browse by component', '部位・構成から探す'),
    files: l('Production documents', '製作資料・数表'),
    records: l('Related records', '関連する記録'),
    drawings: l('Drawings and diagrams', '図面一覧'),
    documents: l('Related resources', '関連資料'),
  };
  function choose(id?: string) {
    setSpecPage(0);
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
  function item(r: Resource) {
    const detail = required.has(r)
      ? part && relevant.has(r)
        ? l('For this part', 'この部品の資料')
        : l('Required', '製作用')
      : roles[r.role];
    return {
      id: r.id,
      label: r.label,
      path: r.path,
      accessibilityLabel: [
        r.label,
        r === primary ? l('Main view', '主図') : undefined,
        roles[r.role],
      ]
        .filter(Boolean)
        .join(' · '),
      detail:
        r === primary
          ? l('Main view', '主図')
          : menu === 'drawings' && sameDrawingRole && !build
            ? undefined
            : detail,
      select: () => preview(r),
    };
  }
  function row(r: Resource) {
    const entry = item(r);
    return (
      <QuietRow
        key={r.id}
        label={r.label}
        accessibilityLabel={entry.accessibilityLabel}
        detail={entry.detail}
        onPress={entry.select}
      />
    );
  }
  return (
    <View style={{ gap: 12 }}>
      {heading(l('Blueprint', '設計図'))}
      {!build && record(o.raw.profiles) && 'brain:fabrication' in o.raw.profiles ? (
        <Note>
          {l(
            'Production details unavailable. Showing the blueprint.',
            '製作情報を確認できないため、設計図を表示しています。',
          )}
        </Note>
      ) : null}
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
            build={build}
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
            {build ? (
              <QuietRow
                icon="document"
                label={l('Assembly and checks', '組立手順と検査条件')}
                detail={build.plan.label}
                onPress={() => preview(build.plan)}
              />
            ) : null}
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
                label={
                  titles.parts +
                  ' (' +
                  (children?.length ?? build?.parts.size ?? design.components.length) +
                  ')'
                }
                onPress={() => browse('parts')}
              />
            ) : null}
            {files.length ? (
              <QuietRow
                icon="document"
                label={titles.files + ' (' + files.length + ')'}
                detail={files.length === 1 ? files[0].label : undefined}
                onPress={() => (files.length === 1 ? preview(files[0]) : browse('files'))}
              />
            ) : null}
            {records.length ? (
              <QuietRow
                icon="document"
                label={titles.records + ' (' + records.length + ')'}
                detail={l(
                  'Open a record to check its design revision',
                  '記録を開いて製作時の設計図の版を確認',
                )}
                onPress={() => browse('records')}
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
        <DesignMenu
          key={menu}
          title={titles[menu]}
          close={() => browse(undefined)}
          items={
            menu === 'parts'
              ? (children ?? design.components).map((p) => {
                  const entry = build?.parts.get(p.id);
                  return {
                    id: p.id,
                    label: build && !entry ? p.label + ' · ' + l('Group', '部位') : p.label,
                    detail: [
                      p.parent ? components.get(p.parent)?.label : undefined,
                      entry ? '×' + entry.quantity + ' · ' + entry.material : undefined,
                    ]
                      .filter(Boolean)
                      .join(' · '),
                    select: () => choose(p.id),
                  };
                })
              : menu === 'records'
                ? records.map((r) => ({
                    id: r.id,
                    label: r.title,
                    detail: r.summary,
                    select: () => {
                      browse(undefined);
                      open(r.id);
                    },
                  }))
                : (menu === 'drawings' ? drawings : menu === 'files' ? files : documents).map(item)
          }
        />
      ) : null}
      {!part ? <Text style={{ color: c.fg, lineHeight: 22 }}>{design.intent}</Text> : null}
      {build ? <FabricationDetails key={component} data={build} part={part} /> : null}
      {specs.length ? heading(l('Specifications', '仕様')) : null}
      <Pager page={specList.page} pages={specList.pages} change={setSpecPage} />
      {specList.visible.map((s) => (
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
          {build?.joints.has(e.id) ? (
            <>
              <Text selectable style={{ color: c.fg }}>
                {l('Fit', '取付')} · {build.joints.get(e.id)?.fit}
              </Text>
              <Text selectable style={{ color: c.fg }}>
                {l('Motion', '可動条件')} · {build.joints.get(e.id)?.motion}
              </Text>
            </>
          ) : null}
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
