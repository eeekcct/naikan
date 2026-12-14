import { useMemo, useState } from 'react';
import { Pressable, View, Text } from 'react-native';
import { canonical, dict, type Brain, type Obj, type View as Spec } from './model';
import { useLanguage } from './language';
import { useOpenObject } from './tab-history-context';
import { timelineRows, formatTimelineDate } from './timeline';
import { hierarchy } from './hierarchy';
import { treeWindow, pageSlice } from './viewer-model';
import { Pager, Note, usePageStart } from './viewer-controls';
import { Input, Empty, Pill, useLabel, row, wrap } from './controls';
import { Glyph, QuietRow, SectionTitle, useColors } from './design';
import { normalize } from './catalog';

export function Timeline({ b, v, items }: { b: Brain; v: Spec; items: Obj[] }) {
  const { t, language } = useLanguage(),
    l = useLabel(),
    c = useColors(),
    open = useOpenObject(),
    { ref, top } = usePageStart();
  const [page, turn] = useState(0),
    [reverse, flip] = useState(false),
    [missing, show] = useState(false);
  const subject = typeof v.history_of === 'string' ? canonical(b, v.history_of) : undefined,
    h = subject ? dict(subject.raw.history ?? {}) : null;
  const timed = useMemo(() => timelineRows(items, v), [items, v]);
  const dated = useMemo(() => new Set(timed?.rows.map((r) => r.object.id)), [timed]);
  if (subject && h && (h.mode === 'none' || h.mode === 'snapshot'))
    return (
      <>
        <Note>{t('Only current state is retained.')}</Note>
        <QuietRow label={subject.title} icon="document" onPress={() => open(subject.id)} />
      </>
    );
  const unknown = items.length - dated.size,
    fallback = !timed || missing;
  const rows = fallback
    ? items.filter((o) => !dated.has(o.id)).map((object) => ({ object, date: '', instant: 0 }))
    : reverse
      ? timed.rows.slice().reverse()
      : timed.rows;
  const part = pageSlice(rows, page, 40);
  const key = (instant: number) => new Date(instant).toISOString().slice(0, 7);
  return (
    <View ref={ref} collapsable={false} style={{ gap: 12 }}>
      {timed ? (
        <>
          <View style={wrap}>
            <Pill
              title={l('Dated', '日付あり') + ' ' + dated.size}
              active={!missing}
              press={() => {
                show(false);
                turn(0);
              }}
            />
            {unknown ? (
              <Pill
                title={l('Undated', '日付なし') + ' ' + unknown}
                active={missing}
                press={() => {
                  show(true);
                  turn(0);
                }}
              />
            ) : null}
            {!missing && dated.size > 1 ? (
              <Pill
                title={reverse ? l('Newest first ↓', '新しい順 ↓') : l('Oldest first ↑', '古い順 ↑')}
                press={() => {
                  flip(!reverse);
                  turn(0);
                }}
              />
            ) : null}
          </View>
          <Note>
            {h ? String(h.mode ?? 'unknown') : t('Coverage unknown')} · {dated.size}/{items.length}
            {t(' dated objects')}
          </Note>
        </>
      ) : (
        <Note>{t('Timeline date field unavailable. Showing the collection instead.')}</Note>
      )}
      {!rows.length ? <Note>{t('No matching objects.')}</Note> : null}
      <View>
        {part.visible.map(({ object: o, date, instant }, i) =>
          fallback ? (
            <QuietRow key={o.id} icon="document" label={o.title} detail={o.summary} onPress={() => open(o.id)} />
          ) : (
            <View key={o.id}>
              {!i || key(part.visible[i - 1].instant) !== key(instant) ? (
                <View style={{ paddingVertical: 10 }}>
                  <SectionTitle>
                    {new Intl.DateTimeFormat(language === 'ja' ? 'ja-JP' : 'en-GB', {
                      timeZone: 'UTC',
                      year: 'numeric',
                      month: 'long',
                    }).format(instant)}
                  </SectionTitle>
                </View>
              ) : null}
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={o.title}
                onPress={() => open(o.id)}
                style={({ pressed }) => ({
                  flexDirection: 'row',
                  gap: 14,
                  backgroundColor: pressed ? c.fill : c.bg,
                })}
              >
                <View style={{ width: 12, alignItems: 'center' }}>
                  <View style={{ height: '100%', width: 1, backgroundColor: c.line }} />
                  <View
                    style={{
                      position: 'absolute',
                      top: 14,
                      width: 9,
                      height: 9,
                      borderRadius: 5,
                      borderWidth: 2,
                      borderColor: c.muted,
                      backgroundColor: c.bg,
                    }}
                  />
                </View>
                <View style={{ flex: 1, gap: 4, paddingTop: 8, paddingBottom: 16 }}>
                  <Note>{formatTimelineDate(date, language)}</Note>
                  <Text style={{ color: c.fg, fontWeight: '600', fontSize: 16 }}>{o.title}</Text>
                  {o.summary ? (
                    <Text numberOfLines={2} style={{ color: c.muted, fontSize: 13, lineHeight: 19 }}>
                      {o.summary}
                    </Text>
                  ) : null}
                  {o.status !== 'active' ? <Note>{o.status}</Note> : null}
                </View>
              </Pressable>
            </View>
          ),
        )}
      </View>
      <Pager
        {...part}
        change={(p) => {
          turn(p);
          top();
        }}
      />
    </View>
  );
}
export function Tree({ items, b }: { items: Obj[]; b: Brain }) {
  const { t } = useLanguage(),
    c = useColors(),
    l = useLabel(),
    open = useOpenObject(),
    { ref, top } = usePageStart();
  const [q, change] = useState(''),
    [page, turn] = useState(0),
    [closed, set] = useState(new Set<string>());
  const h = useMemo(() => hierarchy(b, items), [b, items]);
  const rows = useMemo(() => treeWindow(h.rows, closed, q), [h, closed, q]),
    part = pageSlice(rows, page, 60);
  const searching = !!normalize(q),
    canFold = h.rows.some((r) => r.depth > 0);
  return (
    <View ref={ref} collapsable={false} style={{ gap: 10 }}>
      <Input
        label={l('Search tree', 'ツリーを検索')}
        value={q}
        change={(v) => {
          change(v);
          turn(0);
        }}
      />
      <View style={{ ...wrap, justifyContent: 'space-between' }}>
        <Note>
          {searching
            ? l('Matches', '一致') + ' ' + rows.filter((r) => r.match).length
            : h.unique + ' / ' + h.total + ' ' + t('Tree objects') + ' · ' + h.roots + ' ' + t('Tree roots')}
        </Note>
        {canFold && !searching ? (
          <Pill
            title={closed.size ? l('Expand all', 'すべて展開') : l('Collapse all', 'すべて折りたたむ')}
            press={() => {
              turn(0);
              set(
                closed.size
                  ? new Set()
                  : new Set(h.rows.filter((r, i) => h.rows[i + 1]?.depth > r.depth).map((r) => r.object.id)),
              );
            }}
          />
        ) : null}
      </View>
      {h.detached ? <Note>{t('Tree contains detached or cyclic components.')}</Note> : null}
      {h.limited ? <Note>{t('Tree coverage is limited by depth or row budget.')}</Note> : null}
      {!rows.length ? (
        <Empty
          icon="layers"
          title={t('No matching objects.')}
          hint={l('Try another name.', 'ほかの名前で検索してください。')}
        />
      ) : null}
      <View>
        {part.visible.map(({ r, i, branch, match }) => {
          const o = r.object,
            fold = closed.has(o.id);
          return (
            <View
              key={i}
              style={{
                ...row,
                marginLeft: Math.min(r.depth, 5) * 14,
                borderLeftWidth: r.depth ? 1 : 0,
                borderColor: c.line,
              }}
            >
              {branch && !searching ? (
                <Pressable
                  accessibilityRole="button"
                  accessibilityState={{ expanded: !fold }}
                  accessibilityLabel={(fold ? l('Expand ', '展開 ') : l('Collapse ', '折りたたむ ')) + o.title}
                  style={{ width: 44, minHeight: 46, alignItems: 'center', justifyContent: 'center' }}
                  onPress={() => {
                    const s = new Set(closed);
                    if (fold) s.delete(o.id);
                    else s.add(o.id);
                    set(s);
                  }}
                >
                  <Glyph name={fold ? 'chevron' : 'down'} size={20} color={c.fg} />
                </Pressable>
              ) : (
                <View style={{ width: 44, alignItems: 'center' }}>
                  <Glyph name={branch ? 'folder' : 'document'} size={18} color={c.muted} />
                </View>
              )}
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={o.title}
                onPress={() => open(o.id)}
                style={({ pressed }) => ({
                  flex: 1,
                  minHeight: 48,
                  paddingVertical: 10,
                  justifyContent: 'center',
                  backgroundColor: pressed || match ? c.fill : c.bg,
                  borderBottomWidth: 1,
                  borderColor: c.line,
                })}
              >
                <Text style={{ fontSize: 15, fontWeight: branch ? '600' : '400', color: c.fg }}>{o.title}</Text>
                {r.kind !== 'node' ? <Note>{t(r.kind === 'cycle' ? 'Cycle link' : 'Repeated link')}</Note> : null}
                {r.parent && (r.depth > 5 || i === part.page * 60) ? (
                  <Note>{b.objects.get(r.parent)?.title}</Note>
                ) : null}
                {o.status !== 'active' ? <Note>{o.status}</Note> : null}
              </Pressable>
            </View>
          );
        })}
      </View>
      <Pager
        {...part}
        change={(p) => {
          turn(p);
          top();
        }}
      />
    </View>
  );
}
