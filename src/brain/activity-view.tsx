import {localDay,deviceZone} from './instant';
import { fieldName, metricTitle, intervalTitle, timeFormat } from './activity-labels';
import { runDistanceColumn, runRows } from './runs';
import { RunList } from './run-views';
import { useMemo, useState } from 'react';
import { Text, View } from 'react-native';
import { dict, str, type View as Spec } from './model';
import { metric, rollup, type Column } from './dataset';
import { timeGroup, seriesFields, type Range } from './activity';
import { GeographicView } from './geographic-view';
import { Pill, Sheet, useLabel, wrap, row } from './controls';
import { useColors, QuietRow, SectionTitle } from './design';
import { ColumnChart } from './chart';
import { useLanguage } from './language';
export function ActivityView({
  rows,
  columns,
  v,
  geo,
}: {
  rows: string[][];
  columns: Column[];
  v: Spec;
  geo?: Spec;
}) {
  const { t, language } = useLanguage(),
    l = useLabel(),
    c = useColors();
  const [range, set] = useState<Range>('all'),
    [period, select] = useState(''),
    [mode, show] = useState('chart'),
    [limit, more] = useState(40);
  const [index, inspect] = useState<number>(),
    [chosen, choose] = useState<string>();
  const a = dict(v.aggregate),
    time = columns.findIndex((c) => c.name === a.time_field);
  const isRun = runDistanceColumn(columns, time, geo) >= 0;
  const choices = useMemo(
    () =>
      seriesFields(columns, rows, [geo?.latitude, geo?.longitude]).filter(
        (i) =>
          columns[i].unit === columns.find((c) => c.name === a.field)?.unit ||
          (isRun && a.operation === 'sum' && ['duration_s', 'elevation_gain_m'].includes(columns[i].name)),
      ),
    [columns, rows, geo, a.field, a.operation, isRun],
  );
  const periods = useMemo(
    () => [...new Set(rows.map((r) => timeGroup(r[time], range)).filter(Boolean))].sort().reverse(),
    [rows, range, time],
  );
  const at = Math.max(0, periods.indexOf(period)),
    label = periods[at];
  const data = useMemo(
    () => (range === 'all' ? rows : rows.filter((r) => !!label && timeGroup(r[time], range) === label)),
    [range, label, rows, time],
  );
  const showRuns = mode !== 'chart' && isRun;
  const runs = useMemo(
    () => (showRuns ? runRows(data, columns, time, geo) : undefined),
    [data, columns, time, showRuns, geo],
  );
  const field = (runs && mode !== 'chart' ? undefined : chosen) ?? str(a.field),
    operation = str(a.operation);
  const config = { ...a, field, interval: range === 'year' ? 'month' : range === 'all' ? a.interval : 'day' };
  // Use the protocol's UTC reducer on calendar keys, preserving the original rows for routes and metrics.
  const calendar = data.map(row=>{
    if(!row[time])return row;
    const copy=row.slice();
    copy[time]=localDay(row[time])+'T00:00:00Z';
    return copy;
  });
  const result = rollup(calendar, columns, config),
    total = metric(data, columns, field, operation);

  const format = operation === 'count' ? undefined : timeFormat(field, total.unit);
  const maps = geo && data.length <= 2000 ? geo : undefined;
  const current = mode === 'map' && !maps && !runs ? 'list' : mode;
  const ranges: Record<Range, string> = {
    all: l('All', 'すべて'),
    week: l('Week', '週'),
    month: l('Month', '月'),
    year: l('Year', '年'),
  };
  const selected = index === undefined ? undefined : data[index];
  const date = (value: string) => (value ? localDay(value) : '—');
  const columnIndex = columns.findIndex((c) => c.name === field);
  return (
    <>
      <View style={wrap}>
        <Pill active={current === 'list'} title={l('List', '一覧')} press={() => show('list')} />
        <Pill active={current === 'chart'} title={l('Chart', 'グラフ')} press={() => show('chart')} />
        {maps || isRun ? (
          <Pill active={current === 'map'} title={l('Map', '地図')} press={() => show('map')} />
        ) : null}
      </View>
      <View style={wrap}>
        {(Object.keys(ranges) as Range[]).map((r) => (
          <Pill
            key={r}
            title={ranges[r]}
            active={range === r}
            press={() => {
              set(r);
              select('');
              more(40);
            }}
          />
        ))}
      </View>
      {range !== 'all' ? (
        <View style={{ ...row, justifyContent: 'space-between' }}>
          {at + 1 < periods.length ? (
            <Pill title="‹" label={l('Earlier', '前の期間')} press={() => select(periods[at + 1])} />
          ) : (
            <View />
          )}
          <Text style={{ color: c.fg }}>
            {label ?? '—'}
            {range === 'week' ? ' 〜' : ''} {deviceZone()}
          </Text>
          {at > 0 ? (
            <Pill title="›" label={l('Later', '次の期間')} press={() => select(periods[at - 1])} />
          ) : (
            <View />
          )}
        </View>
      ) : null}
      {choices.length > 1 && (!runs || current === 'chart') && operation !== 'count' ? (
        <View style={wrap}>
          {choices.map((i) => (
            <Pill
              key={i}
              title={fieldName(columns[i].name, language)}
              active={field === columns[i].name}
              press={() => choose(columns[i].name)}
            />
          ))}
        </View>
      ) : null}
      <SectionTitle detail={data.length + l(data.length === 1 ? ' record' : ' records', '件')}>
        {metricTitle(field, operation, language)}
      </SectionTitle>
      <Text style={{ color: c.fg, fontSize: 28, fontWeight: '600' }}>
        {total.value === null ? '—' : format ? format(total.value) : total.value}
        {!format && total.unit && total.unit !== '1' ? ' ' + total.unit : ''}
      </Text>
      {total.count !== total.rows ? (
        <Text style={{ color: c.muted }}>
          {total.count} / {total.rows} {t('values')}
        </Text>
      ) : null}
      {current === 'chart' ? (
        <>
          <ColumnChart
            key={JSON.stringify([field, label, range])}
            items={result.buckets}
            unit={operation === 'count' ? undefined : result.buckets[0]?.unit}
            formatValue={format}
            title={intervalTitle(String(config.interval), field, language)}
            note={result.missing ? deviceZone()+' · ' + result.missing + t(' rows without time') : deviceZone()}
          />
          <Pill title={l('View records for this period', 'この期間の記録を見る')} press={() => show('list')} />
        </>
      ) : runs ? (
        <RunList key={range + label} runs={runs} map={current === 'map'} />
      ) : current === 'map' && maps ? (
        <GeographicView key={range + label} rows={data} columns={columns} spec={maps} />
      ) : (
        <>
          <View>
            {data.slice(0, limit).map((r, i) => (
              <QuietRow
                key={i}
                label={date(r[time])}
                detail={r[columnIndex] ? r[columnIndex] + ' ' + (columns[columnIndex].unit ?? '') : '—'}
                icon="chart"
                onPress={() => inspect(i)}
              />
            ))}
          </View>
          {data.length > limit ? (
            <Pill title={t('Show more · ') + limit + ' / ' + data.length} press={() => more(limit + 40)} />
          ) : null}
          {selected ? (
            <Sheet title={date(selected[time])} close={() => inspect(undefined)}>
              {columns.map((col, i) => (
                <View key={i}>
                  <SectionTitle>{fieldName(col.name, language)}</SectionTitle>
                  <Text selectable style={{ color: c.fg }}>
                    {selected[i] ? selected[i] + ' ' + (col.unit ?? '') : '—'}
                  </Text>
                </View>
              ))}
            </Sheet>
          ) : null}
        </>
      )}
    </>
  );
}
