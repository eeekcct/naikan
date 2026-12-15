import { createContext, useCallback, useContext, useLayoutEffect, useMemo, useState, type ReactNode } from 'react';
import { BackHandler, Platform, Text, View, Pressable } from 'react-native';
import { canonical, list, str, isId, type Brain, type Obj, type Dict } from './model';
import { objectPath } from './storage';
import { useFocusEffect } from 'expo-router';
import { Sheet, Icon, Input, Pill, wrap, useLabel } from './controls';
import { SectionTitle, useColors } from './design';
import { useOpenObject } from './tab-history-context';
import { normalize } from './catalog';
import { useLanguage } from './language';
import type { Position } from './reading-position';

// Only a pushed detail route owns a stack header. A reader embedded in a
// repository tab already has its own navigation and safe area.
export const ChapterRoute = createContext<((reading: boolean) => void) | null>(null);

export function ChapterToolbar({ onBack, children }: { onBack: () => void; children: ReactNode }) {
  const setReading = useContext(ChapterRoute);
  const c = useColors();
  const l = useLabel();
  useLayoutEffect(() => {
    setReading?.(true);
    return () => setReading?.(false);
  }, [setReading]);

  // A chapter is local to the work. Let sheets handle Back first and only
  // intercept it while this reader is focused.
  useFocusEffect(
    useCallback(() => {
      if (Platform.OS !== 'android') return;
      const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
        onBack();
        return true;
      });
      return () => subscription.remove();
    }, [onBack]),
  );
  return (
    <View
      style={{
        flexDirection: 'row',
        alignItems: 'center',
        gap: 5,
        borderBottomWidth: 1,
        borderColor: c.line,
        paddingBottom: 6,
      }}
    >
      <Icon name="back" label={l('Back to book details', '作品詳細に戻る')} press={onBack} />
      {children}
    </View>
  );
}

export function ChapterActions({
  index,
  count,
  move,
  contents,
  details,
  shelf,
}: {
  index: number;
  count: number;
  move: (index: number) => void;
  contents: () => void;
  details: () => void;
  shelf?: () => void;
}) {
  const { t } = useLanguage();
  const l = useLabel(),
    c = useColors();
  const counter = t('Contents') + ' · ' + (index + 1) + ' / ' + count;
  const turn = (delta: number) => {
    const target = index + delta;
    return (
      <View style={{ flex: 1 }}>
        {target >= 0 && target < count ? (
          <Pill
            wide
            label={t(delta < 0 ? 'Previous chapter' : 'Next chapter')}
            title={delta < 0 ? l('Prev', '前の章') : l('Next', '次の章')}
            press={() => move(target)}
          />
        ) : null}
      </View>
    );
  };

  return (
    <View style={{ borderTopWidth: 1, borderColor: c.line, paddingTop: 14, gap: 10 }}>
      <View style={{ flexDirection: 'row', gap: 8, alignItems: 'center' }}>
        {turn(-1)}
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={counter}
          onPress={contents}
          style={{ minHeight: 48, maxWidth: '44%', paddingHorizontal: 8, justifyContent: 'center' }}
        >
          <Text style={{ textAlign: 'center', color: c.fg, fontSize: 13 }}>{counter}</Text>
        </Pressable>
        {turn(1)}
      </View>
      <View style={{ flexDirection: 'row', gap: 10 }}>
        <View style={{ flex: 1 }}>
          <Pill wide title={l('Book details', '作品詳細へ')} press={details} />
        </View>
        {shelf ? (
          <View style={{ flex: 1 }}>
            <Pill wide title={l('Bookshelf', '本棚へ')} press={shelf} />
          </View>
        ) : null}
      </View>
    </View>
  );
}

export function BookContents({
  editions,
  edition,
  chapter,
  saved,
  close,
  enter,
}: {
  editions: Dict[];
  edition: string;
  chapter: string;
  saved: Position | null;
  close: () => void;
  enter: (ed: string, ch: string) => void;
}) {
  const [id, set] = useState(edition),
    [q, search] = useState(''),
    [limit, more] = useState(60);
  const { t } = useLanguage(),
    l = useLabel(),
    c = useColors();
  const chapters = list(editions.find((e) => e.id === id)?.chapters)
    .map((ch, i) => ({ ch, i }))
    .filter(({ ch }) => normalize(str(ch.title)).includes(normalize(q)));
  return (
    <Sheet
      title={t('Contents')}
      close={close}
      header={
        <>
          {editions.length > 1 ? (
            <View style={wrap}>
              {editions.map((e) => (
                <Pill
                  key={str(e.id)}
                  title={str(e.title)}
                  active={id === e.id}
                  press={() => {
                    set(str(e.id));
                    search('');
                    more(60);
                  }}
                />
              ))}
            </View>
          ) : null}
          <Input
            label={l('Find a chapter', '章名を検索')}
            value={q}
            change={(v) => {
              search(v);
              more(60);
            }}
          />
        </>
      }
    >
      <View>
        {chapters.slice(0, limit).map(({ ch, i }) => {
          const here = id === edition && ch.id === chapter,
            marked = saved?.edition === id && saved.chapter === ch.id;
          return (
            <Pressable
              key={str(ch.id)}
              accessibilityRole="button"
              accessibilityLabel={str(ch.title)}
              accessibilityState={{ selected: here }}
              onPress={() => {
                close();
                if (!here) enter(id, str(ch.id));
              }}
              style={{
                padding: 12,
                minHeight: 48,
                gap: 4,
                borderRadius: 9,
                backgroundColor: here ? c.fill : c.bg,
              }}
            >
              <Text style={{ color: c.fg, fontSize: 16, fontWeight: here ? '600' : '400' }}>
                {i + 1}　{str(ch.title)}
              </Text>
              {here || marked ? (
                <Text style={{ color: c.muted, fontSize: 12 }}>
                  {[here ? l('Reading', '読書中') : '', marked ? l('Saved position', 'しおり') : '']
                    .filter(Boolean)
                    .join(' · ')}
                </Text>
              ) : null}
            </Pressable>
          );
        })}
      </View>
      {!chapters.length ? (
        <Text style={{ color: c.muted }}>{l('No chapters found', '該当する章はありません')}</Text>
      ) : null}
      {limit < chapters.length ? (
        <Pill title={l('More chapters', 'さらに表示')} press={() => more(limit + 60)} />
      ) : null}
    </Sheet>
  );
}

type Links = { resolve: (href: string) => Obj | null | undefined; select: (o: Obj) => void };
const Context = createContext<Links | null>(null);
export function InlineLink({ href, children }: { href: string; children: ReactNode }) {
  const ctx = useContext(Context),
    o = ctx?.resolve(href),
    c = useColors(),
    { t } = useLanguage();
  if (o === undefined) return <Text>{children}</Text>;
  if (!o)
    return (
      <Text style={{ color: c.muted }}>
        {children} ({t('Unavailable reference')})
      </Text>
    );
  return (
    <Text accessibilityRole="link" style={{ textDecorationLine: 'underline' }} onPress={() => ctx?.select(o)}>
      {children}
    </Text>
  );
}
export function ArticleLinks({ b, o, path, children }: { b: Brain; o: Obj; path: string; children: ReactNode }) {
  const [item, select] = useState<Obj>(),
    open = useOpenObject(),
    c = useColors(),
    l = useLabel();
  const links = useMemo<Links>(
    () => ({
      select,
      resolve(href) {
        // Resolve only declared targets inside this snapshot. Never open or fetch an arbitrary URL.
        const id = href.match(/^brain:(?:\/\/)?([a-z0-9-]+)(?:#.*)?$/)?.[1];
        if (id && isId(id)) return canonical(b, id) ?? null;
        if (!href || href.startsWith('#') || href.startsWith('/') || /[:?\\]/.test(href)) return;
        const parts = objectPath(b, o.id, path).split('/');
        parts.pop();
        for (const p of href.split('#')[0].split('/')) {
          if (p === '..') {
            if (!parts.length) return;
            parts.pop();
          } else if (p && p !== '.') parts.push(p);
        }
        const [root, target, ...rest] = parts;
        if (!isId(target)) return;
        if (root !== (b.roots.get(target) ?? 'objects')) return;
        const obj = canonical(b, target);
        if (!obj) return null;
        return !rest.length ||
          rest.join('/') === 'object.json' ||
          obj.content.some((f) => f.path === rest.join('/'))
          ? obj
          : null;
      },
    }),
    [b, o, path],
  );
  return (
    <Context.Provider value={links}>
      {children}
      {item ? (
        <Sheet title={l('Preview', 'プレビュー')} close={() => select(undefined)}>
          <SectionTitle>{item.title}</SectionTitle>
          {item.summary ? <Text style={{ color: c.fg, lineHeight: 23 }}>{item.summary}</Text> : null}
          <Pill
            wide
            active
            title={l('Open article', '記事を開く')}
            press={() => {
              select(undefined);
              open(item.id);
            }}
          />
        </Sheet>
      ) : null}
    </Context.Provider>
  );
}
