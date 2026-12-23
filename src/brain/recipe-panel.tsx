import { useState } from 'react';
import { Text, View } from 'react-native';
import { Pill, useLabel } from './controls';
import { useColors, QuietRow } from './design';
import { profile, record } from './graph-profiles';
import { current, type Brain, type Obj, type Dict } from './model';
import { useOpenObject } from './tab-history-context';

const rows = (x: unknown) => (Array.isArray(x) ? x.filter(record) : []);
const text = (x: unknown) => (typeof x === 'string' || typeof x === 'number' ? String(x) : '');
const strings = (x: unknown) => (Array.isArray(x) ? x.map(text).filter(Boolean).join(' · ') : '');

export function RecipePanel({ b, o }: { b: Brain; o: Obj }) {
  const [expanded, expand] = useState(false),
    l = useLabel(),
    open = useOpenObject(),
    c = useColors();
  const recipe = profile(o.raw, 'brain:recipe'),
    run = profile(o.raw, 'brain:recipe-run'),
    data = recipe ?? run;
  if (!data || !current(b, o)) return null;
  const procedure = profile(o.raw, 'brain:procedure');
  const status = (s: unknown) =>
    s === 'pass'
      ? l('Passed', '合格')
      : s === 'fail'
        ? l('Failed', '不合格')
        : s === 'blocked'
          ? l('Blocked', '保留')
          : l('Not run', '未実施');
  function pin(f: unknown) {
    if (!record(f)) return null;
    const id = text(f.object),
      target = b.objects.get(id);
    const available =
      target &&
      target.status === 'active' &&
      target.revision === f.revision &&
      o.relations.some((r) => r.target === id && r.type === (recipe ? 'depends_on' : 'references'));
    const caption = [available ? target.title : id, 'r' + text(f.revision), text(f.path)]
      .filter(Boolean)
      .join(' · ');
    return (
      <View>
        {available ? (
          <QuietRow label={caption} onPress={() => open(id)} />
        ) : (
          <Text style={{ color: c.muted }}>
            {caption} · {l('Revision unavailable', '指定版を確認できません')}
          </Text>
        )}
        {f.sha256 ? (
          <Text selectable style={{ fontSize: 12, color: c.muted }}>
            SHA-256 · {text(f.sha256)}
          </Text>
        ) : null}
      </View>
    );
  }
  function io(label: string, items: unknown) {
    return rows(items).map((x, i) => (
      <View key={i} style={{ gap: 3 }}>
        <Text style={{ fontWeight: '600', color: c.fg }}>
          {label} · {text(x.id)} {x.required === true ? l('(required)', '（必須）') : ''}
        </Text>
        {[x.description, x.media_type, x.substitution].map((v, j) =>
          text(v) ? (
            <Text key={j} style={{ color: c.muted }}>
              {text(v)}
            </Text>
          ) : null,
        )}
        {pin(x.file)}
      </View>
    ));
  }
  const checks = rows(recipe?.checks);
  function step(info: Dict, i: number) {
    const entry = recipe ? rows(procedure?.steps).find((s) => s.id === info.step) : undefined;
    return (
      <View key={i} style={{ gap: 4 }}>
        <Text style={{ fontWeight: '600', color: c.fg }}>
          {i + 1}. {text(entry?.title ?? info.step)}
          {run ? ' · ' + status(info.status) : ''}
        </Text>
        <Text style={{ color: c.fg, lineHeight: 22 }}>{text(entry?.instructions ?? info.note)}</Text>
        {[info.after, info.inputs, info.outputs, info.decisions].map((v, j) =>
          strings(v) ? (
            <Text key={j} style={{ color: c.muted }}>
              {
                [l('After', '前提'), l('Inputs', '入力'), l('Outputs', '出力'), l('Decisions', '判断')][
                  j
                ]
              }{' '}
              · {strings(v)}
            </Text>
          ) : null,
        )}
        {checks
          .filter((x) => Array.isArray(info.checks) && info.checks.includes(x.id))
          .map((x, j) => (
            <Text key={j} style={{ color: c.muted }}>
              {l('Check', '検査')} · {text(x.output)} · {text(x.method)}　{text(x.criterion)}
              {x.tolerance !== undefined ? ' ±' + text(x.tolerance) + text(x.unit) : ''}
            </Text>
          ))}
      </View>
    );
  }
  const assets = o.relations
    .filter((r) => r.type === 'references')
    .map((r) => b.objects.get(r.target))
    .filter((t) => t?.type === 'asset' && t.status === 'active');
  return (
    <View style={{ gap: 10, borderColor: c.line, borderTopWidth: 1, paddingTop: 12 }}>
      {recipe
        ? assets.map(
            (t) =>
              t && (
                <QuietRow
                  key={t.id}
                  label={t.title}
                  detail={l('Related asset', '関連する制作物')}
                  onPress={() => open(t.id)}
                />
              ),
          )
        : null}
      <Pill
        wide
        title={
          expanded
            ? l('Collapse', '閉じる')
            : recipe
              ? l('Recipe and checks', '再現手順と検査条件')
              : l('Run and observations', '実行記録と検査結果')
        }
        press={() => expand(!expanded)}
      />
      {expanded ? (
        <>
          <Text style={{ color: c.fg }}>{text(recipe?.goal ?? run?.at)}</Text>
          {pin(run?.recipe)}
          <Text style={{ color: c.muted }}>{strings(data.environment)}</Text>
          {io(l('Input', '入力'), data.inputs)}
          {rows(data.steps).map(step)}
          {io(l('Output', '出力'), data.outputs)}
          {rows(run?.results).map((r, i) => (
            <Text key={i} style={{ color: c.fg }}>
              {text(r.check)} · {status(r.status)}　
              {[r.value, r.unit, r.observation, r.evidence].map(text).filter(Boolean).join(' ')}
            </Text>
          ))}
          {run ? (
            <Text style={{ color: c.muted }}>
              {l(
                'Recorded observations, not a new verification.',
                '記録時点の結果です。今回の閲覧で再検証は行いません。',
              )}
            </Text>
          ) : null}
        </>
      ) : null}
    </View>
  );
}
