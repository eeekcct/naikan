import { useState } from 'react';
import { Text, View } from 'react-native';
import type { Component } from './blueprint';
import { normalize } from './catalog';
import { Input, Pill, Sheet, useLabel } from './controls';
import { QuietRow, useColors } from './design';
import { trialDesign, type Fabrication } from './fabrication';
import { profile, record } from './graph-profiles';
import type { Brain, Obj } from './model';
import { useOpenObject } from './tab-history-context';
import { Note, Pager } from './viewer-controls';
import { pageSlice } from './viewer-model';

export function DesignMenu({
  title,
  close,
  items,
}: {
  title: string;
  close: () => void;
  items: {
    id: string;
    label: string;
    detail?: string;
    path?: string;
    accessibilityLabel?: string;
    select: () => void;
  }[];
}) {
  const l = useLabel();
  const [query, filter] = useState(''),
    [page, setPage] = useState(0);
  const word = normalize(query);
  const filtered = word
    ? items.filter((x) => normalize([x.label, x.detail, x.id, x.path].join(' ')).includes(word))
    : items;
  const part = pageSlice(filtered, page, 20);
  return (
    <Sheet
      title={title}
      close={close}
      scrollKey={part.page + '/' + word}
      header={
        items.length > 8 ? (
          <Input
            label={l('Filter list', '一覧を絞り込む')}
            value={query}
            change={(s) => {
              filter(s);
              setPage(0);
            }}
          />
        ) : undefined
      }
      footer={<Pager page={part.page} pages={part.pages} change={setPage} />}
    >
      {part.visible.length ? (
        part.visible.map((x) => (
          <QuietRow
            key={x.id}
            label={x.label}
            accessibilityLabel={x.accessibilityLabel}
            detail={x.detail}
            onPress={x.select}
          />
        ))
      ) : (
        <Note>{l('No matches', '該当する項目がありません。')}</Note>
      )}
    </Sheet>
  );
}

export function FabricationDetails({ data, part }: { data: Fabrication; part?: Component }) {
  const l = useLabel(),
    c = useColors();
  const [expanded, set] = useState(false);
  const item = part && data.parts.get(part.id),
    d = data.datum;
  const line = (label: string, value: string) => (
    <View style={{ gap: 3 }}>
      <Note>{label}</Note>
      <Text selectable style={{ color: c.fg, lineHeight: 22 }}>
        {value}
      </Text>
    </View>
  );
  return (
    <View style={{ gap: 10 }}>
      {item ? (
        <>
          {line(l('Quantity', '数量'), String(item.quantity))}
          {line(l('Geometry and sections', '形状・断面'), item.geometry)}
          {line(l('Material', '材料'), item.material)}
          {line(l('Finish', '仕上げ'), item.finish)}
        </>
      ) : (
        line(l('Build scope', '製作範囲'), data.scope)
      )}
      <Pill
        wide
        title={
          expanded
            ? l('Hide drawing conventions', '製図基準を閉じる')
            : l('Origin, axes, scale and tolerances', '原点・座標・縮尺・公差')
        }
        press={() => set(!expanded)}
      />
      {expanded ? (
        <>
          {line(l('Origin', '原点'), d.origin)}
          {line(l('Axes', '座標軸'), d.axes)}
          {line(l('Units and scale', '単位・縮尺'), d.unit + ' · ' + d.scale)}
          {line(l('Tolerances', '公差'), d.tolerances)}
        </>
      ) : null}
    </View>
  );
}

export function TrialBinding({ b, o }: { b: Brain; o: Obj }) {
  const l = useLabel(),
    c = useColors(),
    open = useOpenObject();
  const [check, setCheck] = useState<'checking' | 'unverified' | Obj>();
  const trial = profile(o.raw, 'brain:fabrication-run');
  if (!trial || !record(trial.design) || typeof trial.isolation !== 'string' || b.invalid)
    return null;
  const revision = Number.isSafeInteger(trial.design.revision)
    ? ' · r' + String(trial.design.revision)
    : '';
  return (
    <View style={{ gap: 8 }}>
      <Text style={{ fontWeight: '600', color: c.fg }}>
        {l('Independent build', '再製作の記録')}
        {revision}
      </Text>
      <Text selectable style={{ color: c.fg, lineHeight: 22 }}>
        {trial.isolation}
      </Text>
      {!check ? (
        <Pill
          wide
          title={l('Check design and input references', '設計図の版と入力の指定を照合')}
          press={() => {
            setCheck('checking');
            trialDesign(b, o).then(
              (owner) => setCheck(owner ?? 'unverified'),
              () => setCheck('unverified'),
            );
          }}
        />
      ) : check === 'checking' ? (
        <Note>{l('Checking revisions…', '指定版を照合中…')}</Note>
      ) : check === 'unverified' ? (
        <Note>
          {l(
            'Design or inputs could not be matched. Results are historical.',
            '設計図または入力の指定が未照合です。結果は記録当時のものです。',
          )}
        </Note>
      ) : (
        <QuietRow
          label={check.title}
          detail={l(
            'References match · File contents unchecked',
            '版・入力の指定が一致 · ファイルの内容は未照合',
          )}
          onPress={() => open(check.id)}
        />
      )}
    </View>
  );
}
