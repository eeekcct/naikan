import { useCallback,type ComponentRef, useEffect, useMemo, useRef, useState } from 'react';
import { BackHandler,Platform,View, Text, ScrollView } from 'react-native';
import { Stack,useFocusEffect,router } from 'expo-router';
import { useLanguage } from '../brain/language';
import { useLibrary } from '../brain/session';
import { StackPage } from '../brain/ui';
import { QuietRow, SectionTitle, useColors } from '../brain/design';
import { Input, Pill, Empty, Skeleton, useLabel, wrap, row } from '../brain/controls';
import { directory, pageSlice } from '../brain/viewer-model';
import { Pager, usePageStart } from '../brain/viewer-controls';
import type { Source } from '../brain/model';
export default function Explore() {
  const source = useLibrary().library?.source,
    { t } = useLanguage();
  return (
    <StackPage>
      {source ? (
        <Browser key={source.key} source={source} />
      ) : (
        <Empty icon="broken" title={t('File tree unavailable')} hint={t('Brain unavailable.')} />
      )}
    </StackPage>
  );
}
function Browser({ source }: { source: Source }) {
  const { t } = useLanguage(),
    l = useLabel(),
    c = useColors(),
    { ref, top } = usePageStart();
  const trail = useRef<ComponentRef<typeof ScrollView>>(null);
  const [paths, load] = useState<readonly string[] | null>(),
    [attempt, retry] = useState(0);
  const [folder, setFolder] = useState(''),
    [query, setQuery] = useState(''),
    [deep, setDeep] = useState(false),
    [page, setPage] = useState(0);
  useEffect(() => {
    let live = true;
    (source.listPaths ? source.listPaths() : Promise.resolve(source.paths)).then(
      (p) => {
        if (live) load(p);
      },
      () => {
        if (live) load(null);
      },
    );
    return () => {
      live = false;
    };
  }, [source, attempt]);
  const entries = useMemo(() => directory(paths ?? [], folder, query, deep), [paths, folder, query, deep]);
  const part = pageSlice(entries, page, 50),
    crumbs = folder ? folder.split('/') : [];
  const visit=useCallback((path:string)=>{

    setFolder(path);
    setQuery('');
    setPage(0);
    top();
  },[top]);
  const up=useCallback(()=>visit(folder.split('/').slice(0,-1).join('/')),[folder,visit]);
  useFocusEffect(useCallback(()=>{
    if(!folder||Platform.OS!=='android')return;
    const sub=BackHandler.addEventListener('hardwareBackPress',()=>{up();return true;});
    return ()=>sub.remove();
  },[folder,up]));
  if (paths === undefined) return <Skeleton />;
  if (!paths)
    return (
      <Empty
        icon="broken"
        title={t('File tree unavailable')}
        hint={l('Check your connection and try again.', '接続を確認してください。')}
      >
        <Pill
          title={l('Retry', '再試行')}
          press={() => {
            load(undefined);
            retry(attempt + 1);
          }}
        />
      </Empty>
    );
  return (
    <View ref={ref} collapsable={false} style={{ gap: 12 }}>
      <Stack.Screen options={{
        headerBackVisible:folder?false:undefined,
        headerLeft:folder?()=> <Pill title={l('‹ Parent folder','‹ 親フォルダ')} press={up}/>:undefined,
      }}/>
      <Input
        label={deep ? l('Search files below', '配下のファイルを検索') : t('Filter this folder')}
        value={query}
        change={(q) => {
          setQuery(q);
          setPage(0);
        }}
      />
      {folder ? (
        <ScrollView
          key={folder}
          ref={trail}
          onContentSizeChange={() => trail.current?.scrollToEnd({ animated: false })}
          showsHorizontalScrollIndicator={false}
          horizontal
          contentContainerStyle={row}
          keyboardShouldPersistTaps="handled"
        >
          {['', ...crumbs].map((name, i) => (
            <View key={i} style={row}>
              {i ? <Text style={{ color: c.muted }}>›</Text> : null}
              {i === crumbs.length ? (
                <Text
                  style={{ color: c.fg, fontWeight: '600', maxWidth: 210, paddingVertical: 10 }}
                  numberOfLines={1}
                >
                  {name || t('Files')}
                </Text>
              ) : (
                <Pill title={name || t('Files')} press={() => visit(crumbs.slice(0, i).join('/'))} />
              )}
            </View>
          ))}
        </ScrollView>
      ) : null}
      {query.trim() ? (
        <View style={wrap}>
          {[false, true].map((flag) => (
            <Pill
              key={String(flag)}
              title={flag ? l('Include subfolders', '配下も検索') : l('This folder', 'この階層')}
              active={deep === flag}
              press={() => {
                setDeep(flag);
                setPage(0);
              }}
            />
          ))}
        </View>
      ) : null}
      <SectionTitle detail={String(entries.length)}>
        {query.trim() ? t('Search results') : t('Repository files')}
      </SectionTitle>
      {!entries.length ? (
        <Empty
          icon="folder"
          title={query.trim() ? l('No matches', '該当なし') : l('Empty folder', '空のフォルダ')}
          hint={
            query.trim()
              ? l('Try a shorter name or include subfolders.', '名前の一部や配下のファイルも検索できます。')
              : l('No files here.', '表示できるファイルはありません。')
          }
        />
      ) : null}
      <View>
        {part.visible.map(({ name, path, count }) =>
          count !== undefined ? (
            <QuietRow
              key={path}
              icon="folder"
              label={name}
              detail={l(count + ' files', count + 'ファイル')}
              onPress={() => visit(path)}
            />
          ) : (
            <QuietRow
              key={path}
              icon="document"
              label={name}
              detail={deep && query.trim() && path !== name ? path.slice(0, -name.length) : undefined}
              onPress={() => router.push({ pathname: '/file', params: { path } })}
            />
          ),
        )}
      </View>
      <Pager
        {...part}
        change={(p) => {
          setPage(p);
          top();
        }}
      />
    </View>
  );
}
