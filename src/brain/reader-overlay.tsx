import {
  createContext, useContext, useLayoutEffect, useMemo, useRef, useState,
  type ReactNode,
} from 'react';
import { Platform, Pressable, Text, View, type GestureResponderEvent } from 'react-native';
import { Glyph } from './design';
import { row, useLabel } from './controls';
import { useLanguage } from './language';
import { fraction, pageAt, pageSwipe, scrollProgress } from './reader-progress';

// Reserve the progress strip even when the full controls cover it.
export const readerInsets = { top: 60, bottom: 104, progress: 44 } as const;
// Let the browser handle vertical scrolling and pinch zoom, but reserve
// horizontal strokes for page turns and scrubbing rather than history.
const horizontalGesture = Platform.OS === 'web' ? { touchAction: 'pan-y pinch-zoom' } : {};

type Menu = {
  title: string;
  index: number;
  count: number;
  move: (index: number) => void;
  contents: () => void;
  onBack: () => void;
  shelf?: () => void;
  bookmark?: () => void;
  options: ReactNode;
};
type Pages = { index: number; count: number; go: (page: number) => void };
type Surface = {
  menu: (menu: Menu | null) => void;
  pages: (pages: Pages | null) => void;
  toggle: () => void;
  hide: () => void;
  turn: (delta: number) => void;
  height: number;
};
export const ReaderSurface = createContext<Surface | null>(null);

// The scroll view and the controls are siblings. Toggling the chrome never
// changes the article's frame, the vertical column count or the scroll offset.
export function useReaderSurface(scrollTo: (y: number) => void) {
  const [menu, setMenu] = useState<Menu | null>(null);
  const [pages, setPages] = useState<Pages | null>(null);
  const [shown, show] = useState(false);
  const [height, resize] = useState(0);
  const [percent, report] = useState(0);
  const [scrollable, setScrollable] = useState(false);
  const size = useRef({ height: 0, content: 0, y: 0 });
  const seeking = useRef<number | null>(null);
  const active = useRef<Pages | null>(null);
  useLayoutEffect(() => { active.current = pages; }, [pages]);

  const surface = useMemo<Surface>(() => ({
    menu(next) {
      setMenu(next);
      if (next) resize(size.current.height);
    },
    pages: setPages, height,
    toggle: () => show(v => !v),
    hide: () => show(false),
    turn(delta) {
      const p = active.current;
      if (!p || !delta) return;
      show(false);
      const target = p.index + delta;
      if (target >= 0 && target < p.count) p.go(target);
    },
  }), [height]);

  function update(patch: Partial<typeof size.current>) {
    const s = Object.assign(size.current, patch);
    if (!menu) return;
    if (patch.height !== undefined || patch.content !== undefined) {
      setScrollable(s.content > s.height);
    }
    if (!pages) report(Math.round(100 * scrollProgress(s.y, s.content, s.height)));
  }
  function seek(ratio: number) {
    if (pages) return pages.go(pageAt(ratio, pages.count));
    const y = Math.round(ratio * Math.max(0, size.current.content - size.current.height));
    seeking.current = Math.abs(y - size.current.y) < 1 ? null : y;
    scrollTo(y);
  }
  return {
    surface, menu, pages, shown, percent, scrollable, seek,
    layout(value: number) { if (menu) resize(value); update({ height: value }); },
    content(value: number) { update({ content: value }); },
    drag() { seeking.current = null; if (menu) surface.hide(); },
    scroll(y: number) {
      // Web wheel scrolling does not emit onScrollBeginDrag.
      if (Platform.OS === 'web' && shown && !pages && seeking.current === null &&
          Math.abs(y - size.current.y) > 1) surface.hide();
      if (seeking.current !== null && Math.abs(y - seeking.current) < 1) seeking.current = null;
      update({ y });
    },
  };
}

export function ReaderPage({ menu, children, singleText }: { menu: Menu; children: ReactNode; singleText: boolean }) {
  const surface = useContext(ReaderSurface);
  const start = useRef<{x: number; y: number} | null>(null);
  const moved = useRef(false);
  useLayoutEffect(() => {
    surface?.menu(menu);
    return () => surface?.menu(null);
  }, [surface, menu]);
  useLayoutEffect(() => { surface?.hide(); }, [surface, menu.index]);
  return (
    <Pressable
      testID="reader-page"
      accessible={false}
      onTouchStart={e => {
        const { touches } = e.nativeEvent;
        start.current = touches.length === 1 ? { x: touches[0].pageX, y: touches[0].pageY } : null;
        moved.current = !start.current;
      }}
      onTouchMove={e => {
        const p = start.current;
        const point = e.nativeEvent.touches[0];
        if (p && point && Math.hypot(point.pageX - p.x, point.pageY - p.y) > 9) moved.current = true;
      }}
      onTouchEnd={e => {
        const p = start.current;
        start.current = null;
        const point = e.nativeEvent.changedTouches[0];
        if (p && point && moved.current) surface?.turn(pageSwipe(point.pageX - p.x, point.pageY - p.y));
      }}
      onTouchCancel={() => { start.current = null; moved.current = true; }}
      onPressIn={() => { if (Platform.OS === 'web') moved.current = false; }}
      onLongPress={() => { moved.current = true; }}
      onPress={() => { if (!moved.current) surface?.toggle(); }}
      style={{ ...horizontalGesture, gap: 12, width: '100%', maxWidth: 600, alignSelf: 'center', flexGrow: 1 }}
    >
      {/* Multiple files have independent page numbers. Keep their controls local. */}
      <ReaderSurface.Provider value={singleText ? surface : null}>{children}</ReaderSurface.Provider>
    </Pressable>
  );
}

type Palette = { bg: string; fg: string };
type Reader = ReturnType<typeof useReaderSurface>;

function Progress({ reader, fg, label }: { reader: Reader; fg: string; label: string }) {
  const { pages, percent, seek } = reader;
  const l = useLabel();
  const width = useRef(0);
  const [pending, preview] = useState<number>();
  const position = pages ? (pages.count === 1 ? 1 : fraction(pages.index, pages.count - 1)) : percent / 100;
  const at = pending ?? position;
  const target = (event: GestureResponderEvent) => fraction(event.nativeEvent.locationX - 7, width.current - 14);
  const disabled = pages ? pages.count <= 1 : !reader.scrollable;
  const change = (delta: number) => {
    if (pages) pages.go(Math.max(0, Math.min(pages.count - 1, pages.index + delta)));
    else seek(fraction(position + delta * .05, 1));
  };
  return (
    <View style={{ ...row, gap: 14 }}>
      <View
        testID="reader-seek"
        accessible
        accessibilityRole="adjustable"
        accessibilityLabel={l('Chapter progress', '章内の読書位置')}
        accessibilityValue={{ min: pages ? 1 : 0, max: pages?.count ?? 100, now: pages ? pages.index + 1 : percent, text: label }}
        accessibilityState={{ disabled }}
        accessibilityActions={disabled ? [] : [{ name: 'increment' }, { name: 'decrement' }]}
        onAccessibilityAction={e => change(e.nativeEvent.actionName === 'increment' ? 1 : -1)}
        onLayout={e => { width.current = e.nativeEvent.layout.width; }}
        onStartShouldSetResponder={() => !disabled}
        onResponderGrant={e => preview(target(e))}
        onResponderMove={e => preview(target(e))}
        onResponderRelease={e => { preview(undefined); seek(target(e)); }}
        onResponderTerminate={() => preview(undefined)}
        style={{ ...horizontalGesture, flex: 1, height: 44, justifyContent: 'center', paddingHorizontal: 7 }}
      >
        <View pointerEvents="none" style={{ height: 3 }}>
          <View style={{ position: 'absolute', inset: 0, backgroundColor: fg, opacity: .18, borderRadius: 2 }} />
          <View style={{ backgroundColor: fg, width: `${at * 100}%`, height: 3, borderRadius: 2 }} />
          <View style={{ position: 'absolute', left: `${at * 100}%`, marginLeft: -7, top: -5.5, borderRadius: 7, width: 14, height: 14, backgroundColor: fg }} />
        </View>
      </View>
      <Text style={{ color: fg, fontSize: 14, fontVariant: ['tabular-nums'] }}>
        {pending === undefined ? label : pages ? (pageAt(at, pages.count) + 1) + ' / ' + pages.count : Math.round(at * 100) + '%'}
      </Text>
    </View>
  );
}

export function ReaderOverlay({ reader, bg, fg }: Palette & { reader: Reader }) {
  const { menu, pages, shown, percent, surface } = reader;
  const l = useLabel(), { t } = useLanguage();
  if (!menu) return null;
  const label = pages ? (pages.index + 1) + ' / ' + pages.count : percent + '%';
  const button = { minHeight: 48, minWidth: 44, alignItems: 'center', justifyContent: 'center' } as const;
  function chapter(delta: number) {
    if (!menu) return null;
    const index = menu.index + delta;
    const disabled = index < 0 || index >= menu.count;
    return (
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={t(delta < 0 ? 'Previous chapter' : 'Next chapter')}
        disabled={disabled}
        accessibilityState={{ disabled }}
        onPress={() => menu.move(index)}
        style={{ ...button, ...row, flex: 1, opacity: disabled ? .32 : 1, justifyContent: delta < 0 ? 'flex-start' : 'flex-end' }}
      >
        {delta < 0 ? <Glyph name="mapLeft" color={fg} size={20} /> : null}
        <Text style={{ color: fg, fontSize: 15 }}>{delta < 0 ? l('Prev', '前章') : l('Next', '次章')}</Text>
        {delta > 0 ? <Glyph name="mapRight" color={fg} size={20} /> : null}
      </Pressable>
    );
  }
  return (
    <>
      {!shown ? (
        <Pressable testID="reader-progress" accessibilityRole="button"
          accessibilityLabel={l('Show reading controls', '読書メニューを表示') + ' · ' + label}
          onPress={surface.toggle}
          style={{ ...button, position: 'absolute', bottom: 0, width: '100%', minHeight: readerInsets.progress, backgroundColor: bg }}
        >
          <Text style={{ color: fg, opacity: .62, fontSize: 12, fontVariant: ['tabular-nums'] }}>{label}</Text>
        </Pressable>
      ) : null}
      <View pointerEvents="box-none" style={{ position: 'absolute', inset: 0, display: shown ? 'flex' : 'none' }}>
        <View testID="reader-header" style={{ backgroundColor: bg }}>
          <View style={{ ...row, gap: 0, minHeight: 54, paddingHorizontal: 8, width: '100%', maxWidth: 680, alignSelf: 'center' }}>
            <Pressable accessibilityRole="button" accessibilityLabel={l('Back to book details', '作品詳細に戻る')} onPress={menu.onBack} style={button}>
              <Glyph name="back" color={fg} size={22} />
            </Pressable>
            {menu.shelf ? <Pressable accessibilityRole="button" accessibilityLabel={l('Go to bookshelf', '本棚へ')} onPress={menu.shelf} style={button}>
              <Glyph name="book" color={fg} size={20} />
              <Text style={{ color: fg, fontSize: 10 }}>{l('Shelf','本棚')}</Text>
            </Pressable> : <View style={{ width: 44 }} />}
            <Text numberOfLines={1} style={{ flex: 1, textAlign: 'center', color: fg, fontSize: 15, fontWeight: '500' }}>{menu.title}</Text>
            {menu.bookmark ? <Pressable accessibilityRole="button" accessibilityLabel={t('Bookmark paragraph')} style={button} onPress={menu.bookmark}>
              <Glyph name="bookmark" color={fg} size={21} />
            </Pressable> : <View style={{ width: 44 }} />}
            {menu.options}
          </View>
          <View style={{ height: 1, opacity: .14, backgroundColor: fg }} />
        </View>
        <View testID="reader-footer" style={{ position: 'absolute', bottom: 0, width: '100%', backgroundColor: bg }}>
          <View style={{ height: 1, opacity: .14, backgroundColor: fg }} />
          <View style={{ width: '100%', maxWidth: 680, alignSelf: 'center', paddingHorizontal: 20, paddingBottom: 5 }}>
            <Progress reader={reader} fg={fg} label={label} />
            <View style={row}>
              {chapter(-1)}
              <Pressable accessibilityRole="button" accessibilityLabel={t('Contents')} onPress={menu.contents} style={{ ...button, ...row, flex: 1 }}>
                <Glyph name="rows" color={fg} size={19} />
                <Text style={{ color: fg, fontSize: 15 }}>{t('Contents')}</Text>
              </Pressable>
              {chapter(1)}
            </View>
          </View>
        </View>
      </View>
    </>
  );
}
