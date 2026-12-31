import { useState } from 'react';
import { View, Text, ScrollView, Pressable } from 'react-native';
import { Sheet, Icon, Pill, row, wrap, useLabel } from './controls';
import { Note, Pager, usePageStart } from './viewer-controls';
import { useColors } from './design';
import type { Column } from './dataset';
import { pageSlice } from './viewer-model';

const caption = (col: Column) => col.name + (col.unit ? ' (' + col.unit + ')' : '');
export function DataGrid({
  columns,
  rows,
  total = rows.length,
  offset = 0,
  pageSize = 100,
  move,
  visibility,
}: {
  columns: Column[];
  rows: string[][];
  total?: number;
  offset?: number;
  pageSize?: number;
  move?: (offset: number) => void;
  visibility?: { hidden: Set<number>; hide: (s: Set<number>) => void };
}) {
  const l = useLabel(),
    c = useColors(),
    { ref, top } = usePageStart();
  const [selected, select] = useState<number>(),
    [picker, setPicker] = useState(false),
    [localHidden, setHidden] = useState(new Set<number>()),
    [local, set] = useState(0);
  const { hidden, hide } = visibility ?? { hidden: localHidden, hide: setHidden };
  const shown = columns.flatMap((_, i) => (hidden.has(i) ? [] : [i]));
  const part = pageSlice(rows, local, pageSize),
    page = move ? Math.floor(offset / pageSize) : part.page,
    first = move ? offset : page * pageSize;
  const active = selected === undefined ? undefined : part.visible[selected];
  function change(p: number) {
    select(undefined);
    top();
    if (move) move(p * pageSize);
    else set(p);
  }
  const rowTitle = (i: number) => l('Row ' + (first + i + 1), first + i + 1 + '行目');
  function cells(record?: string[]) {
    return shown.map((i) => {
      const col = columns[i],
        numeric = ['integer', 'number'].includes(col.type);
      return (
        <Text
          key={i}
          numberOfLines={record && col.type !== 'datetime' ? 1 : 2}
          style={{
            width: col.type === 'datetime' ? 143 : numeric ? 116 : 150,
            color: record?.[i] === '' ? c.muted : c.fg,
            fontWeight: record ? '400' : '600',
            paddingHorizontal: 10,
            fontVariant: ['tabular-nums'],
            fontSize: 13,
            textAlign: numeric ? 'right' : 'left',
          }}
        >
          {record ? (col.type === 'datetime' ? record[i].replace('T', '\n') : record[i]) || '—' : caption(col)}
        </Text>
      );
    });
  }
  return (
    <View ref={ref} collapsable={false} style={{ gap: 10 }}>
      <View style={{ ...row, justifyContent: 'space-between' }}>
        <Note>
          {total ? first + 1 + '–' + (first + part.visible.length) + ' / ' : ''}
          {total}
          {l(' rows', '行')} · {shown.length}/{columns.length}
          {l(' columns', '列')}
        </Note>
        <Icon
          name="filter"
          label={l('Visible columns', '表示する列')}
          active={!!hidden.size}
          press={() => setPicker(true)}
        />
      </View>
      <View
        style={{
          backgroundColor: c.surface,
          borderRadius: 12,
          borderWidth: 1,
          borderColor: c.line,
          overflow: 'hidden',
        }}
      >
        <ScrollView horizontal showsHorizontalScrollIndicator>
          <View>
            <View style={{ ...row, gap: 0, minHeight: 44, paddingVertical: 6, backgroundColor: c.fill }}>
              <Text style={{ color: c.muted, width: 48, textAlign: 'center' }}>#</Text>
              {cells()}
            </View>
            {part.visible.map((record, i) => (
              <Pressable
                key={first + i}
                accessibilityRole="button"
                accessibilityLabel={rowTitle(i)}
                onPress={() => select(i)}
                style={({ pressed }) => ({
                  ...row,
                  minHeight: 46,
                  gap: 0,
                  borderTopWidth: 1,
                  borderColor: c.line,
                  backgroundColor: pressed ? c.fill : i % 2 ? c.quiet : c.surface,
                })}
              >
                <Text style={{ color: c.muted, fontSize: 12, width: 48, textAlign: 'center' }}>
                  {first + i + 1}
                </Text>
                {cells(record)}
              </Pressable>
            ))}
          </View>
        </ScrollView>
      </View>
      <Note>
        {total
          ? l(
              'Tap a row for details. A dash marks a null value.',
              '行をタップして詳細を表示。空欄は「—」で示します。',
            )
          : l('No rows', 'データがありません。')}
      </Note>
      <Pager page={page} pages={Math.ceil(total / pageSize)} change={change} />
      {picker ? (
        <Sheet
          title={l('Visible columns', '表示する列')}
          close={() => setPicker(false)}
          footer={<Pill title={l('Done', '完了')} active wide press={() => setPicker(false)} />}
        >
          <View style={wrap}>
            {columns.map((col, i) => (
              <Pill
                key={i}
                active={!hidden.has(i)}
                title={caption(col)}
                press={() => {
                  const next = new Set(hidden);
                  if (next.has(i)) next.delete(i);
                  else if (shown.length > 1) next.add(i);
                  hide(next);
                }}
              />
            ))}
          </View>
          <Pill title={l('Show all columns', 'すべての列を表示')} press={() => hide(new Set())} />
        </Sheet>
      ) : null}
      {active && selected !== undefined ? (
        <Sheet title={rowTitle(selected)} close={() => select(undefined)}>
          {columns.map((col, i) => (
            <View key={i} style={{ borderBottomWidth: 1, borderColor: c.line, gap: 5, paddingBottom: 10 }}>
              <Note>{caption(col)}</Note>
              <Text selectable style={{ color: c.fg, fontSize: 16, lineHeight: 23 }}>
                {active[i] || '—'}
              </Text>
            </View>
          ))}
        </Sheet>
      ) : null}
    </View>
  );
}
