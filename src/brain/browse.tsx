import {isContent} from './updates';
import {UpdateRows} from './update-rows';
import {useTabState} from './tab-memory';
import {names} from './subject-labels';
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { Pressable, Text, View, useWindowDimensions } from 'react-native';
import {
  appendMatches,
  emptyFilter,
  evaluate,
  fields,
  normalize,
  ordered,
  remember,
  toggle,
  type Field,
  type Filter,
} from './catalog';
import { createCatalog, batchSize } from './catalog-index';
import { Pager } from './viewer-controls';
import { pageSlice } from './viewer-model';
import { Empty, Input, Icon, Pill, Sheet, useLabel, row, wrap } from './controls';
import { Glyph, SectionTitle, useColors } from './design';
import { useLanguage } from './language';
import type { Obj } from './model';
const options = (map: Map<string, number>) =>
  [...map.keys()].sort((a, b) => map.get(b)! - map.get(a)! || a.localeCompare(b));
const period = (d: number, ja: boolean) => (ja ? '過去' + d + '日間' : 'Last ' + d + ' days');
type Catalog = ReturnType<typeof createCatalog>;

// The first window can render while later windows are indexed. A cancelled
// query never publishes its result. The next query can reuse completed rows.
function useMatches(index: Catalog, q: string, f: Filter) {
  const [now] = useState(() => Date.now());
  const initial = useMemo(() => {
    const ready = index.lookup(q, f);
    return {
      first: ready ?? evaluate(index.rows.slice(0, batchSize), q, f, now),
      complete: !!ready || index.size <= batchSize,
    };
  }, [index, q, f, now]);
  const [done, finish] = useState<{ request: typeof initial; result?: ReturnType<typeof evaluate> }>();
  useEffect(() => {
    if (initial.complete) return;
    let at = batchSize;
    const result = evaluate([], q, f, now);
    appendMatches(result, initial.first);
    function step() {
      try {
        if (index.rows.length <= at) index.extend();
        appendMatches(result, evaluate(index.rows.slice(at, at + batchSize), q, f, now));
        at += batchSize;
        if (at < index.size) timer = setTimeout(step, 0);
        else finish({ request: initial, result });
      } catch {
        finish({ request: initial });
      }
    }
    let timer = setTimeout(step, 0);
    return () => clearTimeout(timer);
  }, [initial, index, q, f, now]);
  const l = useLabel();
  const status = initial.complete || (done?.request === initial && done.result)
    ? ''
    : done?.request === initial ? l('Count unavailable', '集計できません') : l('Counting…', '集計中…');
  return { ...((done?.request === initial && done.result) || initial.first), status };
}
function Filters({
  rows,
  shelf,
  q,
  filter,
  apply,
  close,
}: {
  rows: Catalog;
  shelf: boolean;
  q: string;
  filter: Filter;
  apply: (f: Filter) => void;
  close: () => void;
}) {
  const [draft, set] = useState(filter),
    [key, pick] = useState<Field>(),
    [query, search] = useState(''),
    [page, go] = useState(0);
  const { t, language } = useLanguage(),
    l = useLabel(),
    c = useColors(),
    { width, fontScale } = useWindowDimensions();
  const labels = {
    sources: t('Source work'),
    leads: t('Lead characters'),
    tags: t('Tags'),
    types: l('Type', '種類'),
  };
  const label = (k: Field, v: string) => (k === 'types' ? names(v)?.[language==='ja'?1:0]??t(v) : v);
  const { matches, counts, status } = useMatches(rows, q, draft);
  const keys: Field[] = shelf ? ['sources', 'leads', 'tags'] : ['types', 'tags'];
  const chosenCounts = key ? counts[key] : undefined;
  const choices = useMemo(() => chosenCounts ? options(chosenCounts) : [], [chosenCounts]);
  const candidates = useMemo(() => {
    if (!key) return [];
    const needle = normalize(query), selected = new Set(draft[key]);
    const values = [...selected, ...choices.filter(v => !selected.has(v))];
    return needle ? values.filter(v => normalize(key === 'types' ? names(v)?.[language==='ja'?1:0]??t(v) : v).includes(needle)) : values;
  }, [key, query, draft, choices, t,language]);
  const choose = (k: Field, v: string) => set((old) => toggle(old, k, v));
  if (key) {
    const selected = new Set(draft[key]);
    const window = pageSlice(candidates, page, 40);
    return (
      <Sheet
        title={labels[key]}
        close={() => pick(undefined)}
        header={
          <>
            <Input
              label={l('Find an option', '候補を検索')}
              value={query}
              change={(v) => {
                search(v);
                go(0);
              }}
            />
            {selected.size ? (
              <View style={row}>
                <View style={{ flex: 1 }}>
                  <Pill
                    active
                    title={
                      label(key, draft[key][0]) +
                      (selected.size > 1
                        ? l(' +' + (selected.size - 1), ' ほか' + (selected.size - 1) + '件')
                        : '') +
                      ' ×'
                    }
                    press={() => choose(key, draft[key][0])}
                  />
                </View>
                {selected.size > 1 ? (
                  <Pill
                    title={l('Clear all', 'すべて解除') + ' (' + selected.size + ')'}
                    press={() => set({ ...draft, [key]: [] })}
                  />
                ) : null}
              </View>
            ) : null}
          </>
        }
        footer={
          <Pill
            wide
            active
            title={l('Back to filters', '条件に戻る') + ' · ' + selected.size + l(' selected', '件を選択中')}
            press={() => pick(undefined)}
          />
        }
      >
        <View>
          <Pager page={window.page} pages={window.pages} change={go} />
          {window.visible.map((v) => (
            <Pressable
              key={v}
              accessibilityRole="checkbox"
              accessibilityLabel={label(key, v)}
              accessibilityState={{ checked: selected.has(v) }}
              onPress={() => choose(key, v)}
              style={{ ...row, minHeight: 48, borderBottomWidth: 1, borderColor: c.line }}
            >
              <Text style={{ color: c.fg, width: 20 }}>{selected.has(v) ? '✓' : '○'}</Text>
              <Text style={{ color: c.fg, flex: 1 }}>{label(key, v)}</Text>
              <Text style={{ color: c.muted }}>{status || (counts[key].get(v) ?? 0)}</Text>
            </Pressable>
          ))}
        </View>
        {!candidates.length ? (
          <Text style={{ color: c.muted }}>{status || l('No matches', '該当する候補がありません')}</Text>
        ) : null}
      </Sheet>
    );
  }
  return (
    <Sheet
      title={l('Filters', '絞り込み')}
      close={close}
      footer={
        <Pill
          wide
          active
          title={
            status ||
            l(
              'Show ' + matches.length + (matches.length === 1 ? ' result' : ' results'),
              matches.length + (shelf ? '作品' : '件') + 'を表示',
            )
          }
          press={() => apply(draft)}
        />
      }
    >
      {keys.map((k) => {
        const total = counts[k].size + draft[k].filter(v => !counts[k].has(v)).length;
        if (!total) return null;
        const values = total <= 5 ? [...new Set([...draft[k], ...options(counts[k])])] : [];
        const small =
          total <= 5 &&
          values.reduce((n, v) => n + label(k, v).length * 14 * fontScale + 58, 0) <
            Math.min(width - 48, 560) * 1.75;
        return (
          <View key={k} style={{ gap: 9 }}>
            <SectionTitle>{labels[k]}</SectionTitle>
            {small ? (
              <View style={wrap}>
                {values.map((v) => (
                  <Pill
                    key={v}
                    label={label(k, v)}
                    title={label(k, v) + '  ' + (status || (counts[k].get(v) ?? 0))}
                    active={draft[k].includes(v)}
                    press={() => choose(k, v)}
                  />
                ))}
              </View>
            ) : (
              <Pill
                label={labels[k]}
                title={
                  (draft[k].length
                    ? label(k, draft[k][0]) + (draft[k].length > 1 ? ' +' + (draft[k].length - 1) : '')
                    : status || l('Choose from ' + total, total + '件から選ぶ')) + ' ›'
                }
                press={() => {
                  pick(k);
                  search('');
                  go(0);
                }}
              />
            )}
            {k === 'tags' && draft.tags.length > 1 ? (
              <View style={wrap}>
                {[true, false].map((every) => (
                  <Pill
                    key={String(every)}
                    title={every ? l('Match all', 'すべて含む') : l('Match any', 'いずれか')}
                    active={draft.every === every}
                    press={() => set({ ...draft, every })}
                  />
                ))}
              </View>
            ) : null}
          </View>
        );
      })}
      {!shelf ? (
        <>
          <SectionTitle>{l('Updated', '更新日')}</SectionTitle>
          <View style={wrap}>
            {[7, 30, 365].map((days) => (
              <Pill
                key={days}
                title={period(days, language === 'ja')}
                active={days === draft.days}
                press={() => set({ ...draft, days: draft.days === days ? 0 : days })}
              />
            ))}
          </View>
        </>
      ) : null}
      <Pill title={l('Reset filters', '絞り込みを解除')} press={() => set(emptyFilter)} />
    </Sheet>
  );
}
type HomeGroup = 'Knowledge' | 'Works' | 'Projects' | 'Recent updates' | 'sync';
const histories = new WeakMap<object, string[]>();
export function Browse({
  items,
  scope,
  shelf = false,
  home,
  synced,
  render,
  body,
  group,
  reload,
}: {
  items: Obj[];
  scope: object;
  shelf?: boolean;
  synced?: ReadonlySet<string>;
  home?: (select:(group:HomeGroup)=>void)=>ReactNode;
  render: (items: Obj[], grid: boolean, record: () => void) => ReactNode;
  body?: (q: string) => ReactNode;
  group?: ReactNode;
  reload?: () => void;
}) {
  const { t, language } = useLanguage(),
    c = useColors(),
    l = useLabel();
  const [q, change] = useTabState('query',''),
    [filter, setFilter] = useTabState('filter',emptyFilter),
    [order, sort] = useTabState<'default' | 'title' | 'date'>('order','default');
  const [grid, setGrid] = useTabState('grid',true),
    [editing, edit] = useState(false),
    [sheet, show] = useState<'sort' | 'filter'>();
  const [history, setHistory] = useState(() => histories.get(scope) ?? []);
  function save(next: string[]) {
    histories.set(scope, next);
    setHistory(next);
  }
  function record() {
    if (!shelf && q.trim()) save(remember(history, q));
  }
  const [section,select]=useTabState<HomeGroup | null>('section',null);
  const updates = section === 'Recent updates' || section === 'sync';
  const scoped = useMemo(() => {
    if (!section) return items;
    if (section === 'Recent updates') return items.filter(isContent);
    if (section === 'sync') return items.filter(o => isContent(o) && synced?.has(o.id));
    return items.filter(o => section === 'Works' ? o.type === 'work' : section === 'Projects' ? o.type === 'project'
      : !['collection','page','work','project'].includes(o.type));
  }, [items,section,synced]);
  const sectionLabel = section === 'sync' ? l('Last sync','今回の同期') :
    section ? t(section) : '';
  const searching = !!section || shelf || editing || !!q.trim() || !!filter.days || fields.some(k => filter[k].length);
  const rows = useMemo(() => createCatalog(searching ? scoped : [], shelf), [scoped, shelf, searching]);
  const { matches, counts, status } = useMatches(rows, q, filter);
  const results = useMemo(() => ordered(matches, order,q).map((r) => r.o), [matches, order,q]);
  const labels = {
    default: l('Default', '標準順'),
    date: l('Recently updated', '更新日順'),
    title: l('Title', 'タイトル順'),
  };
  const chips = fields.flatMap((k) => filter[k].map((v) => ({ k, v })));
  const count = chips.length + Number(!!filter.days);
  function apply(next: Filter) {
    setFilter(next);
    show(undefined);
  }
  const popular = !section && !shelf && !q && !count && editing;
  const tags = useMemo(() => popular ? options(counts.tags).slice(0, 8) : [], [popular, counts.tags]);
  return (
    <>
      <View style={row}>
        <View style={{ flex: 1, minWidth: 0 }}>
          <Input
            value={q}
            label={shelf ? l('Search works', '作品を検索') : t('Search knowledge')}
            change={(v) => {
              change(v);
              edit(true);
            }}
            focus={() => edit(true)}
            submit={record}
          />
        </View>
        {searching ? (
          <Icon name="filter" active={!!count} label={l('Filters', '絞り込み')} press={() => show('filter')} />
        ) : null}
        {shelf ? (
          <Icon
            label={grid ? l('List view', 'リスト表示') : l('Tile view', 'タイル表示')}
            name={grid ? 'rows' : 'grid'}
            press={() => setGrid(!grid)}
          />
        ) : searching ? (
          <Pressable
            accessibilityRole="button"
            onPress={() => {
              edit(false);select(null);
              change('');
              apply(emptyFilter);
              sort('default');
            }}
            style={{ padding: 5, minHeight: 44, justifyContent: 'center' }}
          >
            <Text style={{ color: c.fg, fontSize: 13 }}>{t('Cancel')}</Text>
          </Pressable>
        ) : null}
      </View>
      {sheet === 'filter' ? (
        <Filters rows={rows} shelf={shelf} q={q} filter={filter} apply={apply} close={() => show(undefined)} />
      ) : null}
      {sheet === 'sort' ? (
        <Sheet title={l('Sort by', '並べ替え')} close={() => show(undefined)}>
          {(Object.keys(labels) as (keyof typeof labels)[]).map((k) => (
            <Pill
              key={k}
              wide
              title={labels[k]}
              active={order === k}
              press={() => {
                sort(k);
                show(undefined);
              }}
            />
          ))}
        </Sheet>
      ) : null}
      {!searching ? (
        home?.(group => {select(group); sort(group === 'sync' || group === 'Recent updates' ? 'date' : 'default');})
      ) : !section && !shelf && !q.trim() && !count ? (
        <>
          <SectionTitle>{l('Recent searches', '最近の検索')}</SectionTitle>
          {history.map((term) => (
            <View key={term} style={row}>
              <Pressable accessibilityRole="button" style={{ flex: 1, minHeight:44,justifyContent:'center' }} onPress={() => change(term)}>
                <Text style={{ color: c.fg }}>{term}</Text>
              </Pressable>
              <Icon
                name="close"
                label={l('Remove ', '削除 ') + term}
                press={() => save(history.filter((v) => v !== term))}
              />
            </View>
          ))}
          {history.length ? (
            <Pill title={l('Clear history', '履歴を消去')} press={() => save([])} />
          ) : (
            <Text style={{ color: c.muted }}>
              {l('Search titles, aliases, summaries and tags.', 'タイトル・別名・要約・タグを検索できます。')}
            </Text>
          )}
          {tags.length ? (
            <>
              <SectionTitle>{l('Popular tags', 'よく使うタグ')}</SectionTitle>
              <View style={wrap}>
                {tags.map((tag) => (
                  <Pill key={tag} title={tag} press={() => apply({ ...emptyFilter, tags: [tag] })} />
                ))}
              </View>
            </>
          ) : null}
        </>
      ) : (
        <>
          {!!section?<Pill title={sectionLabel+' ×'} press={()=>{select(null);sort('default');}}/>:null}
          {count ? (
            <View style={wrap}>
              {chips.slice(0, 3).map(({ k, v }) => (
                <Pill
                  key={k + ':' + v}
                  title={(k === 'types' ? names(v)?.[language==='ja'?1:0]??t(v) : v) + ' ×'}
                  press={() => apply(toggle(filter, k, v))}
                />
              ))}
              {chips.length > 3 ? <Pill title={'+' + (chips.length - 3)} press={() => show('filter')} /> : null}
              {filter.days ? (
                <Pill
                  title={period(filter.days, language === 'ja') + ' ×'}
                  press={() => apply({ ...filter, days: 0 })}
                />
              ) : null}
            </View>
          ) : null}
          <View style={row}>
            <Text style={{ color: c.muted, fontSize: 13, flex: 1 }}>
              {status
                ? status
                : shelf
                  ? results.length + l(results.length === 1 ? ' work' : ' works', '作品')
                  : t('Search results') + ' · ' + results.length}
            </Text>
            <View style={{ maxWidth: '42%' }}>{group}</View>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={l('Sort by', '並べ替え')}
              style={{ ...row, minHeight: 44 }}
              onPress={() => show('sort')}
            >
              <Text style={{ color: c.fg, fontSize: 13 }}>{labels[order]}</Text>
              <Glyph name="down" size={16} color={c.muted} />
            </Pressable>
          </View>
           {status?null:results.length ? (
            updates ? <UpdateRows items={results} record={record} criteria={JSON.stringify([section,q,filter,order])}/>
              : render(results, grid, record)
          ) : !items.length && shelf ? (
            <Empty
              icon="book"
              title={l('This shelf is empty', '本棚はまだ空です')}
              hint={l('Add works to this collection in your Brain.', 'Brain 側でこの本棚に作品を追加できます。')}
            >
              {reload ? <Pill title={l('Reload', '再読み込み')} press={reload} /> : null}
            </Empty>
          ) : (
            <Empty
              icon="search"
              title={l('No results', '該当する項目がありません')}
              hint={
                (q.trim()?l('Searched titles, aliases, summaries, tags and other metadata. Body text is excluded. ', 'タイトル・別名・要約・タグなどを検索しました。本文は対象外です。'):'')+
                (count
                  ? l('Try clearing filters.', '条件を減らしてもう一度お試しください。')
                  : t('No matching metadata. Try a shorter or different search term.'))
              }
            >
              {count ? (
                <Pill title={l('Reset filters', '絞り込みを解除')} press={() => apply(emptyFilter)} />
              ) : null}
            </Empty>
          )}
          {!status && q.trim() && !count && !section ? body?.(q) : null}
        </>
      )}
    </>
  );
}
