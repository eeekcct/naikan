import { router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { useCallback, useEffect, useRef, useState, type ComponentRef } from 'react';
import { AppState, ScrollView, StyleSheet, View } from 'react-native';
import type { Block, Book, Chapter, Edition, ReadingTarget, Shelf } from './port';
import { AccessNotice, Action, ContentNotice, Copy, Group, Intro, Notice, Row, Screen, Section, typeface, useColors } from './primitives';
import { useUi } from './provider';
import { defaultSize, fontSizes, resolveReaderContent, selectReadingChapter } from './reading';

const shelfNames: Record<Shelf, string> = { fiction: 'フィクション', technical: '技術' };
const shelfOrder: Shelf[] = ['fiction', 'technical'];
const anchorInset = 10;
const emptyChapterLayout = () => ({ viewport: 0, content: 0, offsets: new Map<string, number>() });
const readingLink = (params: { book: string; edition?: string; chapter?: string; anchor?: string }) => ({ pathname: '/read/[book]' as const, params });
const bookLink = (book: string, edition?: string) => ({ pathname: '/book/[book]' as const, params: { book, ...(edition ? { edition } : {}) } });

export function BookshelfScreen() {
  const { data } = useUi();
  if (data.access !== 'ready') return <Screen title="本棚"><AccessNotice access={data.access} retry={data.retry} /></Screen>;
  return <AuthorizedBookshelf />;
}

function AuthorizedBookshelf() {
  const { data, store } = useUi();
  const [positions, setPositions] = useState(() => store.load().positions);
  useFocusEffect(useCallback(() => {
    setPositions(data.access === 'ready' ? store.load().positions : []);
  }, [data, store]));
  return <Screen title="本棚">
    <Intro label="読書" title="本棚" detail="作品を開いて版と章を選ぶか、前回の続きから読めます。" />
    {!data.books.length && data.index === 'building' ? <ContentNotice status="loading" /> : shelfOrder.map(shelf => {
      const books = data.books.filter(b => b.shelf === shelf);
      const last = [...positions].reverse().find(p => books.some(b => b.id === p.book));
      const resume = books.find(b => b.id === last?.book) ?? books[0];
      const resolution = last && resume && selectReadingChapter(resume, {}, positions);
      return <Section key={shelf} title={shelfNames[shelf]}>
        {books.length ? <>
          {resume && resolution && <Resume book={resume} resolution={resolution} />}
          <Group>{books.map((book, i) => <Row key={book.id} title={book.title} detail={book.subtitle} meta={`${book.editions.length} 版`} icon="book" first={!i} onPress={() => router.push(bookLink(book.id))} />)}</Group>
        </> : <Notice title={`${shelfNames[shelf]}の棚は空です`} detail="この棚に登録された作品はありません。" />}
      </Section>;
    })}
  </Screen>;
}

function Resume({ book, resolution }: { book: Book; resolution: ReturnType<typeof selectReadingChapter> }) {
  const c = useColors();
  const detail = resolution.status === 'ready' ? `${resolution.edition.label} · ${resolution.chapter.title}` : resolution.status === 'edition-missing' ? '保存した版が見つかりません。版を選び直してください。' : '保存した章が見つかりません。章を選び直してください。';
  return <View style={[s.resume, { backgroundColor: c.tint, borderColor: c.line }]}>
    <Copy tone="accent" style={s.kicker}>続きを読む</Copy>
    <Copy style={{ fontSize: 17, fontWeight: '800' }}>{book.title}</Copy>
    <Copy tone="soft">{detail}</Copy>
    <Action label={resolution.status === 'ready' ? `${book.title}を続きから読む` : '版・章を選び直す'} variant="primary" icon="next" style={{ alignSelf: 'flex-start', maxWidth: '100%' }} onPress={() => router.push(readingLink({ book: book.id }))} />
  </View>;
}

export function BookScreen() {
  const { book: id, edition: editionId } = useLocalSearchParams<{ book: string; edition?: string }>();
  const { data, store } = useUi();
  if (data.access !== 'ready') return <Screen title="作品" fallback="/bookshelf"><AccessNotice access={data.access} retry={data.retry} /></Screen>;
  const book = data.books.find(b => b.id === id);
  if (!book) return <Screen title="作品" fallback="/bookshelf"><ContentNotice status={data.index === 'building' ? 'loading' : 'missing'} /></Screen>;
  const edition = book.editions.find(e => e.id === editionId);
  const saved = store.load().positions;
  const target = selectReadingChapter(book, { edition: editionId }, saved);
  const hasSaved = saved.some(p => p.book === id && (!editionId || p.edition === editionId));
  return <Screen title={edition ? '章を選ぶ' : '版を選ぶ'} fallback="/bookshelf">
    <Intro label={shelfNames[book.shelf]} title={book.title} detail={book.subtitle} />
    {editionId && !edition && <Notice title="指定された版は見つかりません" detail="別の版を選んでください。" warning />}
    {hasSaved && <Action variant="primary" label="続きを読む" icon="next" onPress={() => router.push(readingLink({ book: id, edition: editionId }))} />}
    {edition ? <Section title={`${edition.label}の章`}><Group>{edition.chapters.map((chapter, i) => <Row key={chapter.id} title={chapter.title} first={!i} meta={`${i + 1} 章`} selected={hasSaved && target.status === 'ready' && chapter.id === target.chapter.id} onPress={() => router.push(readingLink({ book: id, edition: edition.id, chapter: chapter.id, anchor: chapter.blocks[0]?.id }))} />)}</Group></Section>
      : <Section title="版一覧"><Group>{book.editions.map((e, i) => <Row key={e.id} title={e.label} detail={`${e.chapters.length} 章`} first={!i} onPress={() => router.push(bookLink(id, e.id))} />)}</Group></Section>}
  </Screen>;
}

export function ReaderScreen() {
  const { book: id, edition, chapter, anchor } = useLocalSearchParams<{ book: string; edition?: string; chapter?: string; anchor?: string }>();
  const { data, store } = useUi();
  if (data.access !== 'ready') return <Screen title="リーダー" fallback="/bookshelf"><AccessNotice access={data.access} retry={data.retry} /></Screen>;
  const book = data.books.find(b => b.id === id);
  if (!book) return <Screen title="リーダー" fallback="/bookshelf"><ContentNotice status={data.index === 'building' ? 'loading' : 'missing'} /><Action variant="pill" label="本棚へ" onPress={() => router.navigate('/bookshelf')} /></Screen>;
  // Freeze resolution per navigation. A scroll save must not move the target of the open route.
  return <ResolvedReader key={`${id}:${edition ?? ''}:${chapter ?? ''}:${anchor ?? ''}`} book={book} request={{ book: id, edition, chapter, anchor }} saved={() => store.load().positions} />;
}

function ResolvedReader({ book, request, saved }: { book: Book; request: Partial<ReadingTarget>; saved: () => ReadingTarget[] }) {
  const { data } = useUi();
  const [positions] = useState(saved);
  const result = resolveReaderContent(book, request, positions, data.chapter);
  if (result.status === 'edition-missing' || result.status === 'chapter-missing') return <Screen title="リーダー" fallback="/bookshelf">
    <Notice title={result.status === 'edition-missing' ? '指定された版は見つかりません' : '指定された章は見つかりません'} detail={result.status === 'edition-missing' ? '別の版には自動で切り替えません。版を選び直してください。' : 'この版の章一覧から選び直してください。'} warning />
    <Action variant="pill" label={result.status === 'edition-missing' ? '版を選び直す' : '章一覧へ'} onPress={() => router.replace(bookLink(book.id, result.status === 'chapter-missing' ? result.edition.id : undefined))} />
  </Screen>;
  if (!('chapter' in result)) return <Screen title="リーダー" fallback="/bookshelf"><ContentNotice status={result.status} retry={data.retry} /></Screen>;
  return <ReadingPage key={result.target.anchor} book={book} edition={result.edition} chapter={result.chapter} target={result.target} notice={!!result.notice} />;
}

function ReadingPage({ book, edition, chapter, target, notice }: { book: Book; edition: Edition; chapter: Chapter; target: ReadingTarget; notice: boolean }) {
  const c = useColors();
  const { store } = useUi();
  const [size, setSize] = useState(() => store.load().size);
  const [panel, setPanel] = useState<'toc' | 'size' | null>(null);
  const [saved, setSaved] = useState(false);
  const [viewport, setViewport] = useState(0);
  const list = useRef<ComponentRef<typeof ScrollView>>(null);
  const layout = useRef(emptyChapterLayout());
  const jumpFrame = useRef<number | null>(null);
  const current = useRef(target.anchor);
  const pending = useRef(target.anchor);
  const active = useRef(false);
  const ignoreUntil = useRef(0);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const index = edition.chapters.findIndex(ch => ch.id === chapter.id);
  const headings = chapter.blocks.filter(block => block.role === 'heading');
  const { book: bookId, edition: editionId, chapter: chapterId } = target;
  const save = useCallback(() => {
    return !!current.current && store.savePosition({ book: bookId, edition: editionId, chapter: chapterId, anchor: current.current });
  }, [bookId, chapterId, editionId, store]);
  useFocusEffect(useCallback(() => {
    active.current = true;
    save();
    const sub = AppState.addEventListener('change', state => { if (state !== 'active' && active.current) save(); });
    return () => { active.current = false; sub.remove(); if (timer.current) clearTimeout(timer.current); };
  }, [save]));
  useEffect(() => () => {
    if (timer.current) clearTimeout(timer.current);
    if (jumpFrame.current !== null) {
      cancelAnimationFrame(jumpFrame.current);
      jumpFrame.current = null;
    }
  }, []);
  function scheduleJump() {
    if (!pending.current || jumpFrame.current !== null) return;
    jumpFrame.current = requestAnimationFrame(() => {
      jumpFrame.current = null;
      const { viewport, content, offsets } = layout.current;
      const offset = offsets.get(pending.current);
      if (!list.current || !viewport || !content || offset === undefined) return;
      const y = Math.max(0, offset - anchorInset);
      // Android clamps against the mounted content height. Do not consume the
      // anchor until the viewport and content callbacks report a reachable offset.
      if (y > Math.max(0, content - viewport)) return;
      ignoreUntil.current = Date.now() + 450;
      list.current.scrollTo({ y, animated: false });
      pending.current = '';
    });
  }
  function togglePanel(nextPanel: NonNullable<typeof panel>) {
    if (!panel) {
      // The chapter ScrollView unmounts while a panel is open. Its measurements
      // must not restore the new mount, particularly after changing font size.
      layout.current = emptyChapterLayout();
      pending.current = current.current;
      setViewport(0);
    }
    setPanel(panel === nextPanel ? null : nextPanel);
  }
  function next(nextChapter: Chapter, start = nextChapter.blocks[0]?.id) {
    if (active.current) save();
    setPanel(null);
    router.replace(readingLink({ book: book.id, edition: edition.id, chapter: nextChapter.id, anchor: start }));
  }
  function font(nextSize: number) {
    setSize(nextSize);
    store.saveSize(nextSize);
  }
  const sizeIndex = fontSizes.findIndex(x => x === size);
  return <Screen title="リーダー" fallback="/bookshelf" fixed>
    <View style={[s.tools, { backgroundColor: c.panel, borderBottomColor: c.line }]}>
      <View style={s.toolsInner}>
        <Action label="目次" icon="list" selected={panel === 'toc'} onPress={() => togglePanel('toc')} />
        <Action label="文字サイズ" icon="type" selected={panel === 'size'} onPress={() => togglePanel('size')} />
        <Action label={saved ? '位置を保存済み' : '位置を保存'} icon={saved ? 'check' : undefined} selected={saved} onPress={() => setSaved(active.current && save())} />
      </View>
    </View>
    {/* Keep the panel separate from the measured chapter scroll view. */}
    {panel ? <ScrollView key="panel" style={{ flex: 1 }} contentContainerStyle={{ padding: 20, paddingBottom: 36 }}><View style={s.panel}>
      {panel === 'toc' ? <>
        <Intro label={edition.label} title="目次" />
        <Section title="この章の見出し">
          {headings.length ? <Group>{headings.map((heading, i) => <Row title={heading.text} key={heading.id} selected={heading.id === target.anchor} first={!i} onPress={() => next(chapter, heading.id)} />)}</Group>
            : <Notice title="この章には見出しがありません" />}
        </Section>
        <Section title="この版の章"><Group>{edition.chapters.map((ch, i) => <Row title={ch.title} key={ch.id} selected={ch.id === chapter.id} meta={`${i + 1} 章`} first={!i} onPress={() => next(ch)} />)}</Group></Section>
        <Action variant="pill" label="版を切り替える" onPress={() => { if (active.current) save(); setPanel(null); router.push(bookLink(book.id)); }} />
      </> : <>
        <Intro label="読書設定" title="文字サイズ" detail="本文の文字サイズを変更します。" />
        <View style={s.sizeControls}>
          <Action label="文字を小さく" variant="pill" disabled={sizeIndex <= 0} onPress={() => font(fontSizes[sizeIndex - 1] ?? defaultSize)} />
          <Copy style={{ fontSize: 19, fontWeight: '800' }}>{size}</Copy>
          <Action label="文字を大きく" variant="pill" disabled={sizeIndex === fontSizes.length - 1} onPress={() => font(fontSizes[sizeIndex + 1] ?? defaultSize)} />
        </View>
        <ReadingBlock block={{ id: 'sample', role: 'paragraph', text: '窓を開けると、朝の風がページをそっとめくった。' }} size={size} />
      </>}
      <Action label="完了" variant="primary" onPress={() => setPanel(null)} />
    </View></ScrollView> : <ScrollView key="chapter" ref={list} style={{ flex: 1 }} scrollEventThrottle={32} contentContainerStyle={s.readerScroll}
      onLayout={e => {
        const height = e.nativeEvent.layout.height;
        layout.current.viewport = height;
        setViewport(height);
        scheduleJump();
      }}
      onContentSizeChange={(_, height) => { layout.current.content = height; scheduleJump(); }}
      onScroll={e => {
        if (!active.current || pending.current || Date.now() < ignoreUntil.current) return;
        const y = e.nativeEvent.contentOffset.y + anchorInset + 4;
        const point = chapter.blocks.findLast(b => (layout.current.offsets.get(b.id) ?? Infinity) <= y)?.id ?? chapter.blocks[0]?.id;
        if (!point || point === current.current) return;
        current.current = point;
        if (saved) setSaved(false);
        if (timer.current) clearTimeout(timer.current);
        timer.current = setTimeout(() => { if (active.current) save(); }, 160);
      }}>
      <View style={s.page}>
        <View style={[s.chapterTop, { borderBottomColor: c.line }]}>
          <Copy tone="accent" style={s.kicker}>{`${edition.label}  /  第 ${index + 1} 章 ・ 全 ${edition.chapters.length} 章`}</Copy>
          <Copy tone="soft" style={{ fontSize: 15 }}>{book.title}</Copy>
          <Copy heading style={{ fontFamily: typeface, fontSize: size + 10, lineHeight: Math.round((size + 10) * 1.4), fontWeight: '700' }}>{chapter.title}</Copy>
        </View>
        {notice && <Notice title="前の位置を復元できませんでした" detail="段落または見出しが見つからないため、章の先頭から表示しています。" warning />}
        {chapter.blocks.map((block, i) => <View key={block.id}
          // The last block must be tall enough to align at the inset; allow 1 dp for layout rounding.
          style={i > 0 && i === chapter.blocks.length - 1 ? { minHeight: Math.max(0, viewport - anchorInset + 1) } : undefined}
          onLayout={e => {
            // All blocks share the same offset parent. Leave the title visible at chapter start.
            layout.current.offsets.set(block.id, i === 0 ? 0 : e.nativeEvent.layout.y + s.readerScroll.paddingTop);
            if (pending.current === block.id) scheduleJump();
          }}><ReadingBlock block={block} size={size} /></View>)}
      </View>
    </ScrollView>}
    {!panel && <View style={[s.chapterFooter, { backgroundColor: c.panel, borderTopColor: c.line }]}><View style={s.chapterFooterInner}>
      <Action label="前の章" icon="back" disabled={index <= 0} onPress={() => next(edition.chapters[index - 1])} />
      <Action label="次の章" icon="next" disabled={index >= edition.chapters.length - 1} onPress={() => next(edition.chapters[index + 1])} />
    </View></View>}
  </Screen>;
}

export function ReadingBlock({ block, size = defaultSize }: { block: Block; size?: number }) {
  const c = useColors();
  if (block.role === 'heading') return <Copy heading style={{ fontFamily: typeface, fontSize: size + 4, lineHeight: Math.ceil((size + 4) * 1.5), fontWeight: '700', marginTop: 10 }}>{block.text}</Copy>;
  if (block.role === 'code') return <View style={{ padding: 12, backgroundColor: c.tint, borderRadius: 9 }}><Copy style={{ fontFamily: 'monospace', fontSize: Math.max(14, size - 2), lineHeight: Math.ceil(size * 1.55) }}>{block.text}</Copy></View>;
  return <Copy style={{ fontFamily: typeface, fontSize: size, lineHeight: Math.ceil(size * 1.82) }}>{block.text}</Copy>;
}
const s = StyleSheet.create({
  kicker: { fontSize: 13, lineHeight: 19, fontWeight: '800', letterSpacing: 0.55 },
  resume: { borderWidth: 1, borderRadius: 14, padding: 14, gap: 6 },
  tools: { borderBottomWidth: StyleSheet.hairlineWidth },
  toolsInner: { width: '100%', maxWidth: 700, alignSelf: 'center', paddingHorizontal: 8, flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between' },
  panel: { width: '100%', maxWidth: 590, alignSelf: 'center', gap: 13 },
  sizeControls: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10 },
  readerScroll: { paddingHorizontal: 23, paddingTop: 24 },
  page: { width: '100%', maxWidth: 590, alignSelf: 'center', gap: 20 },
  chapterTop: { paddingBottom: 18, borderBottomWidth: StyleSheet.hairlineWidth, gap: 5 },
  chapterFooter: { borderTopWidth: StyleSheet.hairlineWidth },
  chapterFooterInner: { width: '100%', maxWidth: 700, alignSelf: 'center', paddingHorizontal: 12, flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between' },
});
