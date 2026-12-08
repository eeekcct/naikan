import { router } from 'expo-router';
import { useState } from 'react';
import { View } from 'react-native';
import { useUi, type Scenario } from './provider';
import { Action, Copy, Group, Intro, Notice, Row, Screen, Section, useColors } from './primitives';

const scenarios: readonly { key: Scenario; title: string; detail: string }[] = [
  { key: 'ready', title: '通常表示', detail: 'サンプル資料を表示する' },
  { key: 'checking', title: '閲覧権限を確認中', detail: '確認が終わるまで内容を隠す' },
  { key: 'locked', title: '権限を確認できない', detail: 'ツリー・検索・本文をロックする' },
  { key: 'failed', title: '接続に失敗', detail: '失敗の理由と再確認を表示する' },
  { key: 'empty', title: '閲覧対象なし', detail: 'リポジトリ一覧と本棚を空にする' },
  { key: 'indexing', title: '検索対象を準備中', detail: '検索結果に準備中の案内を表示する' },
  { key: 'partial', title: '検索範囲が一部のみ', detail: '未取得の項目があることを表示する' },
];

export function ConnectionScreen() {
  const { data, demo } = useUi();
  return <Screen title="接続設定">
    <Intro label="アクセス" title="GitHub への接続" detail="閲覧できるのは、アプリと利用者の両方に許可されたリポジトリだけです。" />
    {demo ? <>
      <Notice title="未接続 · デモ" detail="実際の GitHub アカウントやリポジトリには接続しません。この画面で流れと表示状態だけを確認できます。" icon="lock" />
      <Action label="接続の流れを確認" variant="primary" icon="next" onPress={() => router.push('/preflow')} />
      <Section title="表示状態を試す" note="サンプル表示の切り替えです。アカウントや権限は変更されません。">
        <Group>{scenarios.map((item, i) => <Row key={item.key} title={item.title} detail={item.detail} selected={demo.scenario === item.key} first={!i} onPress={() => demo.setScenario(item.key)} />)}</Group>
      </Section>
    </> : <Notice title="接続アダプターが設定されていません" detail="この UI には認可やログアウトを実行する接続処理が含まれていません。" icon="lock" warning>
      <Action label="再確認" variant="pill" onPress={data.retry} />
    </Notice>}
  </Screen>;
}

const steps = [
  { title: '接続先の準備', text: 'ネイティブ版では、利用者が用意した GitHub App の公開 Client ID を使います。対象は事前に選択されたリポジトリに限ります。' },
  { title: 'GitHub で認可', text: 'ネイティブ版では表示されたコードを、有効期限内に GitHub の画面で入力します。このデモでは実際の認可コードは発行されません。' },
  { title: '閲覧対象を確認', text: '認可が済んだら、アプリの対象と利用者の閲覧権限の両方を確認します。対象がなければ資料は表示しません。' },
];
const outcomes = [
  { title: 'コードの入力待ち', detail: 'ネイティブ版では残り時間を表示し、待機を中止できます。' },
  { title: '認可が拒否されました', detail: '資料にはアクセスできません。対象の設定を確認してください。' },
  { title: 'コードの期限が切れました', detail: '期限が切れたコードは使えません。ネイティブ版では新しい接続を開始します。' },
  { title: '認可済み・閲覧対象なし', detail: 'アプリで選択され、利用者にも閲覧権限のあるリポジトリがありません。' },
  { title: '接続に失敗しました', detail: '認可や閲覧対象は確定していません。資料は表示しません。' },
];
export function PreflowScreen() {
  const { demo } = useUi();
  const [index, setIndex] = useState(0);
  const [outcome, setOutcome] = useState<number | null>(null);
  const c = useColors();
  if (!demo) return <Screen title="接続手順" fallback="/connection"><Notice title="デモ専用の画面です" /></Screen>;
  const step = steps[index];
  return <Screen title="接続手順" fallback="/connection">
    <Intro label={`デモ  /  ${index + 1} / ${steps.length}`} title={step.title} detail={step.text} />
    <Notice title="実際には接続しません" detail="GitHub には接続せず、入力や外部ページへの移動も行いません。" />
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
      {index < steps.length - 1 && <Action label="次の手順" variant="primary" icon="next" onPress={() => { setIndex(index + 1); setOutcome(null); }} />}
      <Action label={index === steps.length - 1 ? '接続設定に戻る' : '中止'} variant="pill" onPress={() => router.dismissTo('/connection')} />
    </View>
    <Section title="認可中・認可後の表示例" note="どの例を開いても認可は実行されません。">
      <Group>{outcomes.map((item, i) => <Row key={item.title} title={item.title} first={!i} selected={outcome === i} detail={outcome === i ? item.detail : undefined} onPress={() => setOutcome(outcome === i ? null : i)} />)}</Group>
    </Section>
    {outcome !== null && <View accessibilityLiveRegion="polite" style={{ borderLeftColor: c.line, borderLeftWidth: 2, paddingLeft: 12 }}><Copy>{outcomes[outcome].detail}</Copy></View>}
  </Screen>;
}
