import { router, useLocalSearchParams } from 'expo-router';
import { useRef, useState, type ComponentRef } from 'react';
import { FlatList, Image, ScrollView, View } from 'react-native';
import type { Block, Preview } from './port';
import { AccessNotice, Action, ContentNotice, Copy, Group, Intro, Notice, Row, Screen, Section, kindLabels, useColors } from './primitives';
import { useUi } from './provider';
import { ReadingBlock } from './reader';

type Table = Extract<Preview, { kind: 'table' }>;
type Picture = Extract<Preview, { kind: 'image' }>;
export function FileScreen() {
  const { id, anchor } = useLocalSearchParams<{ id: string; anchor?: string }>();
  const { data } = useUi();
  if (data.access !== 'ready') return <Screen title="ファイル" fallback="/explore"><AccessNotice access={data.access} retry={data.retry} /></Screen>;
  const result = data.document(id);
  if (!('value' in result)) return <Screen title="ファイル" fallback="/explore"><ContentNotice status={result.status} retry={data.retry} /></Screen>;
  const { entry, preview } = result.value;
  if (preview.kind === 'markdown' || preview.kind === 'text') return <DocumentBody key={`${id}:${anchor ?? ''}`} title={entry.label} path={entry.path} blocks={preview.blocks} anchor={anchor} kind={preview.kind} />;
  if (preview.kind === 'table') return <TableBody title={entry.label} path={entry.path} table={preview} />;
  return <Screen title="画像" fallback="/explore"><Intro label="画像" title={entry.label} detail={entry.path} />{preview.kind === 'image' && <ImageBody key={id} picture={preview} />}</Screen>;
}
function DocumentBody({ title, path, blocks, anchor, kind }: { title: string; path: string; blocks: readonly Block[]; anchor?: string; kind: 'markdown' | 'text' }) {
  const ref = useRef<ComponentRef<typeof ScrollView>>(null);
  const done = useRef(false);
  const c = useColors();
  const [viewHeight, setViewHeight] = useState(540);
  const headings = blocks.filter(b => b.role === 'heading');
  const missing = !!anchor && !headings.some(h => h.id === anchor);
  const { id } = useLocalSearchParams<{ id: string }>();
  return <Screen title={kindLabels[kind]} fallback="/explore" fixed>
    <ScrollView ref={ref} style={{ flex: 1 }} onLayout={e => setViewHeight(e.nativeEvent.layout.height)} contentContainerStyle={{ padding: 20, paddingBottom: 36 }}>
      <View style={{ width: '100%', maxWidth: 590, alignSelf: 'center', gap: 18 }}>
        <Intro label={kindLabels[kind]} title={title} detail={path} />
        {missing && <Notice title="見出しは見つかりませんでした" detail="文書の先頭から表示しています。" warning />}
        {!!headings.length && <Section title="文書内の見出し"><Group>{headings.map((h, i) => <Row key={h.id} title={h.text} first={!i} selected={h.id === anchor} onPress={() => router.replace({ pathname: '/file/[id]', params: { id, anchor: h.id } })} />)}</Group></Section>}
        {blocks.map(b => <View key={b.id} onLayout={event => {
          if (b.id !== anchor || done.current) return;
          const y = event.nativeEvent.layout.y;
          requestAnimationFrame(() => { ref.current?.scrollTo({ y, animated: false }); done.current = true; });
        }}><ReadingBlock block={b} /></View>)}
        {!!anchor && !missing && <View style={{ height: viewHeight * 0.8, backgroundColor: c.bg }} />}
      </View>
    </ScrollView>
  </Screen>;
}
function TableBody({ title, path, table }: { title: string; path: string; table: Table }) {
  const c = useColors();
  const width = 134;
  const row = (values: readonly string[], header = false) => <View accessibilityRole="row" style={{ flexDirection: 'row', borderBottomWidth: 1, borderColor: c.line, backgroundColor: header ? c.tint : c.panel }}>
    {values.map((value, i) => <View key={i} accessibilityRole={header ? 'columnheader' : 'cell'} style={{ width, padding: 12, borderRightWidth: 1, borderColor: c.line }}><Copy style={{ fontWeight: header ? '800' : '400' }}>{value}</Copy></View>)}
  </View>;
  return <Screen title="表" fallback="/explore" fixed>
    <View style={{ flex: 1, gap: 14, padding: 20, width: '100%', maxWidth: 670, alignSelf: 'center' }}>
      <Intro label="表" title={title} detail={path} />
      <Copy tone="soft">{table.rows.length} 行 · {table.columns.length} 列　横にスクロールできます。</Copy>
      <ScrollView horizontal style={{ flex: 1 }} contentContainerStyle={{ alignItems: 'stretch' }}>
        <View accessibilityRole="table" style={{ width: width * table.columns.length, borderWidth: 1, borderColor: c.line, alignSelf: 'stretch' }}>
          {row(table.columns, true)}
          <FlatList data={table.rows} keyExtractor={(_, i) => String(i)} renderItem={({ item }) => row(item)} />
        </View>
      </ScrollView>
    </View>
  </Screen>;
}
function ImageBody({ picture }: { picture: Picture }) {
  const c = useColors();
  const [zoom, setZoom] = useState(false);
  const [failed, setFailed] = useState(false);
  const [width, setWidth] = useState(280);
  if (failed) return <ContentNotice status="invalid" />;
  return <>
    <Action label={zoom ? '縮小' : '拡大'} variant="pill" style={{ alignSelf: 'flex-start' }} onPress={() => setZoom(!zoom)} />
    <View onLayout={event => setWidth(event.nativeEvent.layout.width)} style={{ borderWidth: 1, borderColor: c.line, backgroundColor: c.panel, borderRadius: 12, overflow: 'hidden' }}>
      <ScrollView horizontal><Image accessibilityLabel={picture.alt} accessible source={{ uri: picture.uri }} onError={() => setFailed(true)} resizeMode="contain" style={{ width: width * (zoom ? 2 : 1), height: width * (zoom ? 2 : 1) * picture.height / picture.width }} /></ScrollView>
    </View>
    <Copy tone="soft">{picture.alt}</Copy>
  </>;
}
