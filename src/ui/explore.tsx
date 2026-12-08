import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { Pressable, StyleSheet, TextInput, View } from 'react-native';
import { useUi } from './provider';
import type { Filters, Kind, SearchHit } from './port';
import { AccessNotice, Action, ContentNotice, Copy, Group, Icon, Intro, Notice, Row, Screen, Section, entryHref, kindIcons, kindLabels, useColors } from './primitives';

function openHit(hit: SearchHit) {
  if (hit.reading) router.push({ pathname: '/read/[book]', params: hit.reading });
  else if (hit.anchor) router.push({ pathname: '/file/[id]', params: { id: hit.id, anchor: hit.anchor } });
  else router.push(entryHref(hit));
}

export function HomeScreen() {
  const c = useColors();
  const { data, mode } = useUi();
  const [input, setInput] = useState('');
  const [filter, setFilter] = useState<Filters>({});
  const [expanded, setExpanded] = useState(false);
  const [focused, setFocused] = useState(false);
  const query = data.access === 'ready' ? input.trim() : '';
  const results = query ? data.search(query, filter) : [];
  const update = (value: string) => { setInput(value); if (!value.trim()) { setFilter({}); setExpanded(false); } };
  return <Screen>
    <View style={[s.search, { backgroundColor: c.panel, borderColor: focused ? c.accent : c.line }]}>
      <Icon name="search" color={c.accent} />
      <TextInput accessibilityLabel="資料を検索" placeholder="資料を検索" placeholderTextColor={c.soft} style={[s.input, { color: c.ink }]} value={data.access === 'ready' ? input : ''} onChangeText={update} onFocus={() => setFocused(true)} onBlur={() => setFocused(false)} editable={data.access === 'ready'} returnKeyType="search" autoCorrect={false} autoCapitalize="none" />
      {!!query && <Action label="検索を消去" variant="icon" icon="close" onPress={() => update('')} />}
    </View>
    {data.access !== 'ready' && <AccessNotice access={data.access} retry={data.retry} settings={false} />}
    {query ? <>
      <View style={s.space}>
        <Copy heading style={{ fontSize: 17, fontWeight: '800' }}>検索結果</Copy>
        <Action label="絞り込み" icon="settings" variant="pill" selected={expanded || Object.keys(filter).length > 0} onPress={() => setExpanded(!expanded)} />
      </View>
      {expanded && <Group><View style={{ padding: 13, gap: 10 }}>
        <FilterLine label="種類" values={Object.entries(kindLabels).map(([id, label]) => ({ id, label }))} active={filter.kind} onChange={id => setFilter({ ...filter, kind: id as Kind | undefined })} />
        <FilterLine label="カテゴリ" values={data.categories.map(id => ({ id, label: id }))} active={filter.category} onChange={category => setFilter({ ...filter, category })} />
        <FilterLine label="リポジトリ" values={data.repositories} active={filter.repo} onChange={repo => setFilter({ ...filter, repo })} />
        <Action label="絞り込みを解除" onPress={() => setFilter({})} />
      </View></Group>}
      {data.index === 'building' && <Notice title="検索対象を準備しています" detail="利用できる範囲から順次表示します。" />}
      {data.index === 'partial' && <Notice title="検索対象は一部のみです" detail="未取得のファイルと未抽出の見出しは結果に含まれません。" />}
      {results.length ? <>
        <Copy tone="soft" style={{ fontSize: 13 }}>{results.length} 件</Copy>
        <Group>{results.map((result, index) => <Row key={`${result.repo}:${result.id}:${result.anchor ?? ''}`} title={result.heading ?? result.label} meta={result.heading ? `見出し · ${result.label}` : kindLabels[result.kind]} detail={result.path} icon={kindIcons[result.kind]} first={!index} onPress={() => openHit(result)} />)}</Group>
      </> : data.index !== 'building' && <Notice title="一致する資料はありません" detail="別の語句を入力するか、絞り込みを変更してください。" />}
    </> : <>
      <Section title="資料を開く">
        <Group>
          <Row title="リポジトリ" detail="フォルダからファイルを探す" icon="folder" first onPress={() => router.push('/explore')} />
          <Row title="本棚" detail="フィクションと技術を読む" icon="book" onPress={() => router.push('/bookshelf')} />
        </Group>
      </Section>
      <Section title="設定">
        <Group><Row title="接続設定" detail={mode === 'demo' ? '接続の流れと状態を確認' : '閲覧権限と対象を確認'} icon="settings" first onPress={() => router.push('/connection')} /></Group>
      </Section>
      {mode === 'demo' && <View style={[s.demo, { borderTopColor: c.line }]}>
        <Copy tone="accent" style={{ fontSize: 13, fontWeight: '800' }}>デモ · サンプル資料のみ</Copy>
        <Copy tone="soft" style={{ fontSize: 13, lineHeight: 20 }}>GitHub には接続していません。</Copy>
      </View>}
    </>}
  </Screen>;
}

function FilterLine({ label, values, active, onChange }: { label: string; values: readonly { id: string; label: string }[]; active?: string; onChange: (id?: string) => void }) {
  return <View style={{ gap: 6 }}><Copy style={{ fontWeight: '700' }}>{label}</Copy><View style={s.chips}>
    <Action variant="pill" label="すべて" selected={!active} onPress={() => onChange()} />
    {values.map(item => <Action variant="pill" key={item.id} label={item.label} selected={active === item.id} onPress={() => onChange(item.id)} />)}
  </View></View>;
}

export function ExploreScreen() {
  const { data, mode } = useUi();
  return <Screen title="リポジトリ">
    {data.access !== 'ready' ? <AccessNotice access={data.access} retry={data.retry} /> : <>
      <Intro label="閲覧できる場所" title="リポジトリを選ぶ" detail={mode === 'demo' ? '合成ファイルを使って、フォルダをたどる操作を試せます。' : '閲覧を許可されたリポジトリを表示します。'} />
      {data.repositories.length ? <Section title="リポジトリ一覧"><Group>{data.repositories.map((repo, i) => <Row key={repo.id} title={repo.label} detail={repo.description} first={!i} icon="folder" onPress={() => router.push({ pathname: '/repo/[repo]', params: { repo: repo.id } })} />)}</Group></Section> : <Notice title="閲覧できるリポジトリがありません" detail="接続設定で対象を確認してください。" />}
    </>}
  </Screen>;
}

export function RepoScreen() {
  const { repo, folder } = useLocalSearchParams<{ repo: string; folder?: string }>();
  const { data } = useUi();
  if (data.access !== 'ready') return <Screen title="ファイル" fallback="/explore"><AccessNotice access={data.access} retry={data.retry} /></Screen>;
  const result = data.browse(repo, folder);
  if (!('value' in result)) return <Screen title="ファイル" fallback="/explore">
    {result.status === 'empty' ? <Notice title="この場所にはファイルがありません" detail="上の階層に戻るか、別のリポジトリを選んでください。" /> : <ContentNotice status={result.status} retry={data.retry} />}
  </Screen>;
  const repository = data.repositories.find(r => r.id === repo);
  const { title, path, entries } = result.value;
  return <Screen title="ファイル" fallback="/explore">
    <Intro label={folder ? (repository?.label ?? 'フォルダ') : 'リポジトリ'} title={title} detail={path} />
    {folder && <Pressable accessibilityRole="button" accessibilityLabel="リポジトリの先頭へ" onPress={() => router.navigate({ pathname: '/repo/[repo]', params: { repo } })} style={{ minHeight: 44, justifyContent: 'center' }}><Copy tone="accent" style={{ fontWeight: '700' }}>リポジトリの先頭へ</Copy></Pressable>}
    {result.status === 'partial' && <Notice title="フォルダを一部だけ取得しました" detail="未取得の項目は表示していません。" />}
    {!!entries.length && <Section title="ファイルとフォルダ"><Group>{entries.map((entry, i) => <Row key={entry.id} title={entry.label} detail={entry.path} meta={[kindLabels[entry.kind], entry.bytes == null ? '' : `${entry.bytes.toLocaleString('ja-JP')} B`].filter(Boolean).join(' · ')} icon={kindIcons[entry.kind]} first={!i} onPress={() => router.push(entryHref(entry))} />)}</Group></Section>}
  </Screen>;
}
const s = StyleSheet.create({
  search: { minHeight: 55, borderWidth: 1.5, borderRadius: 14, paddingHorizontal: 14, flexDirection: 'row', alignItems: 'center', gap: 10 },
  input: { flex: 1, minWidth: 0, paddingVertical: 10, minHeight: 50, fontSize: 17 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 7 },
  space: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 9 },
  demo: { borderTopWidth: StyleSheet.hairlineWidth, paddingTop: 14, marginTop: 20, gap: 1 },
});
