import { createContext, useCallback, useContext, useLayoutEffect, useMemo, useState, type ReactNode } from 'react';
import { BackHandler, Platform, Text, View, Pressable } from 'react-native';
import { canonical, list, str, isId, type Brain, type Obj, type Dict } from './model';
import { objectPath } from './storage';
import { useFocusEffect } from 'expo-router';
import { Sheet, Input, Pill, wrap, useLabel } from './controls';
import { SectionTitle, useColors } from './design';
import { useOpenObject } from './tab-history-context';
import {chapterPage} from './book-contents';
import {Pager,usePageStart} from './viewer-controls';
import { useLanguage } from './language';
import type { Position } from './reading-position';

// Only a pushed detail route owns a stack header. A reader embedded in a
// repository tab already has its own navigation and safe area.
export const ChapterRoute = createContext<((reading: boolean) => void) | null>(null);

export function ChapterNavigation({ onBack }: { onBack: () => void }) {
  const setReading = useContext(ChapterRoute);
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
  return null;
}

export function BookContents({
  editions, edition, chapter, saved, marked, close, enter, disabled = false,
}: {
  editions: Dict[];
  edition: string;
  chapter?: string;
  saved: Position | null;
  marked: Position | null;
  close?: () => void;
  enter: (ed: string, ch: string) => void;
  disabled?: boolean;
}) {
  const [id, set] = useState(edition);
  const [query, search] = useState('');
  const [page, go] = useState<number>();
  const [sheetKey, resetSheet] = useState(0);
  const {t} = useLanguage(), l = useLabel(), c = useColors();
  const {ref,top} = usePageStart();
  const chapters = list(editions.find(e => e.id === id)?.chapters);
  const current = edition === id ? chapter : undefined;
  const resumed = saved?.edition === id ? saved.chapter : undefined;
  const bookmark = marked?.edition === id ? marked.chapter : undefined;
  const result = chapterPage(chapters,query,page,current ?? resumed);
  const pager = <Pager page={result.page} pages={result.pages} change={n=>{
    go(n);
    if (close) resetSheet(k=>k+1);
    else top();
  }}/>;
  const header = <>
    {close && editions.length > 1 ? <View style={wrap}>
      {editions.map(e => <Pill key={str(e.id)} title={str(e.title)} active={id === e.id}
        press={() => {set(str(e.id)); search(''); go(undefined); resetSheet(k=>k+1);}}/>)}
    </View> : null}
    <Input label={l('Find a chapter', '章名・章番号で検索')} value={query}
      change={v=>{search(v); go(undefined);}}/>
  </>;
  const rows = <>
    {pager}
    <View>
      {result.visible.map(({chapter:ch,number}) => {
        const here = current === ch.id;
        const detail = [
          here ? l('Reading','読書中') : '',
          !here && resumed === ch.id ? l('Reading position','読書位置') : '',
          bookmark === ch.id ? l('Bookmark','しおり') : '',
        ].filter(Boolean).join(' · ');
        return <Pressable key={str(ch.id)} accessibilityRole="button" accessibilityLabel={str(ch.title)}
          accessibilityState={{selected:here,disabled}} accessibilityHint={detail || undefined} disabled={disabled}
          onPress={()=>{close?.(); if(!here) enter(id,str(ch.id));}}
          style={{minHeight:48,paddingVertical:12,paddingHorizontal:close?12:0,gap:4,
            borderRadius:9,backgroundColor:here?c.fill:c.bg}}>
          <Text style={{color:c.fg,fontSize:16,fontWeight:here?'600':'400'}}>{number}　{str(ch.title)}</Text>
          {detail?<Text style={{color:c.muted,fontSize:12}}>{detail}</Text>:null}
        </Pressable>;
      })}
    </View>
    {!result.count?<Text style={{color:c.muted}}>{l('No chapters found','該当する章はありません')}</Text>:null}
    {pager}
  </>;
  if (close) return <Sheet key={sheetKey} title={t('Contents')} close={close} header={header}>{rows}</Sheet>;
  return <View ref={ref} collapsable={false} style={{gap:8}}>
    <SectionTitle detail={query.trim()?result.count+' / '+chapters.length:String(chapters.length)}>{t('Contents')}</SectionTitle>
    {header}{rows}
  </View>;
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
