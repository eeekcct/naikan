import {deviceZone} from './instant';
import { MapControls, inset, bottomInset } from './map-controls';
import { useState, useMemo } from 'react';
import { View, Text, Pressable } from 'react-native';
import { type Run, type RunSummary, runPage, runPageSize, trackColumns, trackView, clock } from './runs';
import { type Point, geographicProjection, initialViewport, clipSegment } from './geographic';
import { GeographicView } from './geographic-view';
import { useLocalMap, Stroke } from './offline-maps';
import { Pill, useLabel, row, Sheet, wrap } from './controls';
import { SectionTitle, useColors } from './design';

function simplify(lines: Point[][], budget: number) {
  const count = lines.reduce((n, s) => n + s.length, 0),
    stride = Math.ceil(count / budget);
  return lines.slice(0, budget).map((line) => line.filter((_, i) => i % stride === 0 || i === line.length - 1));
}
function Routes({ runs, focus, small = false }: { runs: Run[]; focus?: Run; small?: boolean }) {
  const [vp, change] = useState(initialViewport);
  const [width, set] = useState(0),
    height = small ? 69 : 260,
    c = useColors();
  const sets = useMemo(
    () =>
      runs
        .map((r) => ({
          active: !focus || focus === r,
          lines: simplify(r.segments, small ? 26 : Math.floor(1300 / runs.length)),
        }))
        .sort((a, b) => Number(a.active) - Number(b.active)),
    [runs, small, focus],
  );
  const project = useMemo(
    () =>
      geographicProjection(
        sets.flatMap((x) => x.lines),
        small ? width : width - inset,
        small ? height : height - bottomInset(width),
        vp,
      ),
    [sets, width, height, small, vp],
  );
  const local = useLocalMap(small ? undefined : project, width, height);
  return (
    <>
      <View
        onLayout={(e) => set(e.nativeEvent.layout.width)}
        style={{
          width: small ? 78 : '100%',
          height,
          backgroundColor: c.fill,
          overflow: 'hidden',
          borderRadius: 10,
        }}
      >
        {local.lines}
        {project
          ? sets.map(({ lines, active }) =>
              lines.map((line) =>
                line.map((point, i) => {
                  const a = project(point),
                    color = active ? (c.dark ? '#6ddbc2' : '#007563') : c.muted;
                  const b = i ? project(line[i - 1]) : null;
                  if (!b)
                    return a.x < 0 || a.y < 0 || a.x > width || a.y > height ? null : (
                      <View
                        key={i}
                        style={{
                          position: 'absolute',
                          left: a.x - 2,
                          top: a.y - 2,
                          width: 4,
                          height: 4,
                          borderRadius: 2,
                          backgroundColor: color,
                        }}
                      />
                    );
                  const segment = clipSegment(a, b, width, height);
                  return !segment || Math.abs(a.wrappedLongitude - b.wrappedLongitude) > 180 ? null : (
                    <Stroke
                      key={i}
                      a={segment[0]}
                      b={segment[1]}
                      color={color}
                      weight={small ? 1.5 : active ? 3 : 1}
                    />
                  );
                }),
              ),
            )
          : null}
        {!small && project ? <MapControls width={width} viewport={vp} change={change} /> : null}
      </View>
      {local.credit}
    </>
  );
}
const distance = (r: Run) => (r.km === undefined ? '—' : r.km.toFixed(2) + ' km');
function Detail({ run, close }: { run: Run; close: () => void }) {
  const c = useColors(),
    l = useLabel();
  const stats = [
    [l('Duration', '時間'), clock(run.seconds)],
    [l('Average pace', '平均ペース'), run.pace === undefined ? '—' : clock(run.pace) + ' /km'],
    [l('Average heart rate', '平均心拍数'), run.pulse === undefined ? '—' : run.pulse + ' bpm'],
    [l('Ascent', '獲得標高'), run.gain === undefined ? '—' : run.gain + ' m'],
  ];
  return (
    <Sheet
      title={run.name || run.date}
      close={close}
      header={
        <Text style={{ color: c.muted }}>
          {distance(run)}　{clock(run.seconds)}　{run.pace === undefined ? '—' : clock(run.pace) + ' /km'}
        </Text>
      }
    >
      <Text style={{ color: c.muted }}>{run.date} {deviceZone()}</Text>
      <Text style={{ color: c.fg, fontSize: 32, fontWeight: '600' }}>{distance(run)}</Text>
      <View style={wrap}>
        {stats.map(([key, value]) => (
          <View key={key} style={{ width: '48%', gap: 4, paddingBottom: 10 }}>
            <Text style={{ color: c.muted, fontSize: 12 }}>{key}</Text>
            <Text style={{ color: c.fg, fontSize: 18 }}>{value}</Text>
          </View>
        ))}
      </View>
      {run.segments.length ? (
        run.samples.length ? (
          <GeographicView rows={run.samples} columns={trackColumns} spec={trackView} />
        ) : (
          <Routes runs={[run]} />
        )
      ) : (
        <Text style={{ color: c.muted }}>{l('No recorded route', 'ルートの記録はありません')}</Text>
      )}
      {run.memo ? (
        <>
          <SectionTitle>{l('Notes', 'メモ')}</SectionTitle>
          <Text selectable style={{ color: c.fg, lineHeight: 23 }}>
            {run.memo}
          </Text>
        </>
      ) : null}
      {run.laps.length ? (
        <>
          <SectionTitle>{l('Splits', 'ラップ')}</SectionTitle>
          {run.laps.map(({ km, seconds }, i) => (
            <View
              key={i}
              style={{
                ...row,
                justifyContent: 'space-between',
                borderBottomColor: c.line,
                borderBottomWidth: 1,
                paddingVertical: 8,
              }}
            >
              <Text style={{ color: c.muted }}>{i + 1}</Text>
              <Text style={{ color: c.fg }}>{km} km</Text>
              <Text style={{ color: c.fg }}>{clock(seconds)}</Text>
              <Text style={{ color: c.fg }}>{clock(seconds / km)} /km</Text>
            </View>
          ))}
        </>
      ) : null}
    </Sheet>
  );
}
export function RunList({ runs, map }: { runs: RunSummary[]; map: boolean }) {
  const l = useLabel(),
    c = useColors(),
    [detail, open] = useState<Run>(),
    [focus, select] = useState<Run>(),
    [page, turn] = useState(0);
  const count = runPageSize,
    visible = useMemo(() => runPage(runs, page), [runs, page]);
  const gps = useMemo(() => visible.filter((r) => r.segments.length), [visible]);
  const active = focus && gps.includes(focus) ? focus : gps[0];
  const timed = runs.filter((r) => r.seconds !== undefined);
  return (
    <>
      <Text style={{ color: c.muted }}>
        {l('Total duration', '合計時間')}　{timed.length ? clock(timed.reduce((s, r) => s + r.seconds!, 0)) : '—'}
        {timed.length !== runs.length ? ' · ' + timed.length + ' / ' + runs.length : ''}
      </Text>
      {map ? (
        <>
          <Text style={{ color: c.muted }}>
            GPS　{gps.length} / {visible.length}
            {runs.length > count ? l(' on this page', '（このページ）') : ''}
          </Text>
          {active ? (
            <>
              <Routes runs={gps} focus={active} />
              <Pill active title={l('View run', '走行詳細') + ' · ' + active.date} press={() => open(active)} />
            </>
          ) : (
            <Text style={{ color: c.muted }}>{l('No recorded route', 'ルートの記録はありません')}</Text>
          )}
        </>
      ) : null}
      <View>
        {visible.map((r, i) => (
          <Pressable
            key={i}
            accessibilityRole="button"
            accessibilityLabel={[r.date, r.name].filter(Boolean).join(' · ')}
            accessibilityState={{ selected: map && active === r }}
            onPress={() => (map && r.segments.length && r !== active ? select(r) : open(r))}
            style={{
              ...row,
              gap: 12,
              borderBottomWidth: 1,
              borderColor: c.line,
              paddingVertical: 13,
              backgroundColor: map && r === active ? c.fill : c.bg,
            }}
          >
            {!map && r.segments.length ? <Routes runs={[r]} small /> : null}
            <View style={{ flex: 1, gap: 4 }}>
              <Text style={{ color: c.muted, fontSize: 12 }}>
                {r.date} {deviceZone()}{!r.segments.length ? l(' · No GPS', ' · GPSなし') : ''}
              </Text>
              {r.name ? <Text style={{ color: c.fg, fontSize: 16, fontWeight: '600' }}>{r.name}</Text> : null}
              <Text style={{ color: c.fg }}>
                {distance(r)}　{clock(r.seconds)}　{r.pace === undefined ? '—' : clock(r.pace) + ' /km'}
              </Text>
            </View>
            <Text style={{ color: c.muted }}>›</Text>
          </Pressable>
        ))}
      </View>
      {runs.length > count ? (
        <View style={wrap}>
          {page ? <Pill title={l('Previous', '前へ')} press={() => turn(page - 1)} /> : null}
          <Text style={{ color: c.muted }}>
            {page + 1} / {Math.ceil(runs.length / count)}
          </Text>
          {(page + 1) * count < runs.length ? (
            <Pill title={l('Next', '次へ')} press={() => turn(page + 1)} />
          ) : null}
        </View>
      ) : null}
      {detail ? <Detail run={detail} close={() => open(undefined)} /> : null}
    </>
  );
}
