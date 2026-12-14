import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { Text, View, TextInput } from 'react-native';
import { useColors, SectionTitle } from './design';
import { Pill, useLabel, row, wrap } from './controls';
import { importMap, readMaps, writeMaps } from './map-store';
import { readLines, bounds, crop, regions, sizeOf, storageLimit, type Region, type Extent } from './map-regions';
import { coastSegments, geographicProjection, type ScreenPoint } from './geographic';

type Maps = { maps: Region[]; state: 'busy' | 'ready' | 'failed'; save: (next: Region[]) => Promise<void> };
const Context = createContext<Maps | null>(null);
export function MapProvider({ children }: { children: ReactNode }) {
  const [maps, set] = useState<Region[]>([]),
    [state, status] = useState<Maps['state']>('busy');
  useEffect(() => {
    let live = true;
    readMaps()
      .then((raw) => {
        if (live) {
          set(regions(raw));
          status('ready');
        }
      })
      .catch(() => {
        if (live) status('failed');
      });
    return () => {
      live = false;
    };
  }, []);
  async function save(next: Region[]) {
    const raw = JSON.stringify(next),
      verified = regions(raw);
    status('busy');
    try {
      await writeMaps(raw);
      set(verified);
      status('ready');
    } catch (e) {
      status(state);
      throw e;
    }
  }
  return <Context.Provider value={{ maps, state, save }}>{children}</Context.Provider>;
}
export function Stroke({
  a,
  b,
  color,
  weight = 1,
}: {
  a: ScreenPoint;
  b: ScreenPoint;
  color: string;
  weight?: number;
}) {
  const dx = b.x - a.x,
    dy = b.y - a.y,
    length = Math.hypot(dx, dy);
  return length > 0 ? (
    <View
      style={{
        position: 'absolute',
        left: (a.x + b.x - length) / 2,
        top: (a.y + b.y - weight) / 2,
        width: length,
        height: weight,
        backgroundColor: color,
        transform: [{ rotate: Math.atan2(dy, dx) + 'rad' }],
      }}
    />
  ) : null;
}
type Project = ReturnType<typeof geographicProjection>;
export function useLocalMap(project: Project, width: number, height: number) {
  const ctx = useContext(Context),
    c = useColors(),
    l = useLabel();
  const layers = useMemo(
    () =>
      project
        ? ctx?.maps
            .map((m) => ({ ...coastSegments(m.lines, project, width, height), credit: m.credit }))
            .filter((m) => m.segments.length)
        : undefined,
    [ctx?.maps, project, width, height],
  );
  let left = 1000;
  const credit: string[] = [];
  const lines = layers?.map((m) => {
    if (left <= 0) return null;
    credit.push(m.credit);
    const visible = m.segments.slice(0, left);
    left -= m.limited ? 1001 : m.segments.length;
    return visible.map(([a, b], i) => <Stroke key={i} a={a} b={b} color={c.dark ? '#56605e' : '#c0c7c3'} />);
  });
  return {
    lines,
    credit: credit.length ? (
      <Text style={{ fontSize: 11, color: c.muted }}>
        {[...new Set(credit)].join(' · ')}
        {left < 0 ? l(' · Reduced detail', ' · 一部省略') : ''}
      </Text>
    ) : null,
  };
}
const kb = (n: number) => Math.ceil(n / 1024) + ' KiB';
function Preview({ lines }: { lines: Region['lines'] }) {
  const [width, set] = useState(0),
    height = 150,
    c = useColors();
  const project = geographicProjection(
    lines.map((line) => line.map(([lon, lat], row) => ({ lon, lat, row }))),
    width,
    height,
  );
  return (
    <View
      onLayout={(e) => set(e.nativeEvent.layout.width)}
      style={{ height, backgroundColor: c.fill, borderRadius: 10, overflow: 'hidden' }}
    >
      {project
        ? coastSegments(lines, project, width, height).segments.map(([a, b], i) => (
            <Stroke key={i} a={a} b={b} color={c.muted} />
          ))
        : null}
    </View>
  );
}
export function MapManager() {
  const { maps, state, save } = useContext(Context)!,
    l = useLabel(),
    c = useColors();
  const [lines, set] = useState<Region['lines']>(),
    [name, title] = useState(''),
    [credit, attribute] = useState(''),
    [limits, change] = useState<string[]>([]),
    [error, warn] = useState(''),
    [removing, confirm] = useState<number>(),
    [loading, load] = useState(false);
  const clipped = useMemo(
    () => (lines && limits.every((s) => s.trim()) ? crop(lines, limits.map(Number) as Extent) : []),
    [lines, limits],
  );
  const next = { name: name.trim(), credit: credit.trim(), lines: clipped };
  const capacity =
    maps.length < 12 &&
    sizeOf([...maps, next]) <= storageLimit &&
    clipped.reduce((n, line) => n + line.length, 0) <= 24000;
  async function pick() {
    warn('');
    load(true);
    confirm(undefined);
    try {
      const text = await importMap();
      if (text === undefined) return;
      const value = readLines(JSON.parse(text));
      set(value);
      change(bounds(value).map(String));
      title('');
      attribute('');
    } catch {
      warn(
        l(
          'Choose GeoJSON with line or polygon geometry, up to 1 MiB and 24,000 points.',
          '線・面を含む GeoJSON を選択してください（1 MiB、24,000 点まで）。',
        ),
      );
    } finally {
      load(false);
    }
  }
  async function commit(data: Region[]) {
    try {
      await save(data);
      warn('');
      set(undefined);
      confirm(undefined);
    } catch {
      warn(
        l(
          'Could not save maps. Check device storage.',
          '地図を保存できません。端末の空き容量を確認してください。',
        ),
      );
    }
  }
  const input = (label: string, value: string, onChangeText: (v: string) => void, maxLength: number) => (
    <View key={label} style={{ flexGrow: 1, gap: 5 }}>
      <Text style={{ fontSize: 12, color: c.muted }}>{label}</Text>
      <TextInput
        accessibilityLabel={label}
        value={value}
        onChangeText={onChangeText}
        maxLength={maxLength}
        autoCapitalize="none"
        autoCorrect={false}
        style={{ color: c.fg, padding: 10, minHeight: 44, backgroundColor: c.fill, borderRadius: 8 }}
      />
    </View>
  );
  return (
    <>
      <SectionTitle detail={(maps.length ? kb(sizeOf(maps)) : '0 KiB') + ' / 2 MiB'}>
        {l('Saved areas', '保存した地域')}
      </SectionTitle>
      <Text style={{ color: c.muted, fontSize: 13 }}>
        {l(
          'Import a local basemap you can use. Shared across Brains on this device. Do not import private tracks.',
          '利用可能な背景地図を端末から読み込みます。全 Brain で共有するため、個人の走行データは取り込まないでください。',
        )}
      </Text>
      {error ? (
        <Text accessibilityRole="alert" style={{ color: c.fg }}>
          {error}
        </Text>
      ) : null}
      {state === 'failed' ? (
        <>
          <Text style={{ color: c.fg }}>{l('Cannot read saved areas', '保存地域を開けません')}</Text>
          <Pill
            title={removing === -1 ? l('Confirm reset', '削除を確定') : l('Reset maps', '地図を初期化')}
            press={() => (removing === -1 ? void commit([]) : confirm(-1))}
          />
        </>
      ) : null}
      {state === 'ready' && !loading ? (
        <>
          {maps.map((m, i) => (
            <View key={i} style={{ gap: 6 }}>
              <View style={row}>
                <Text style={{ flex: 1, color: c.fg }}>
                  {m.name} · {kb(sizeOf(m))}
                </Text>
                <Pill
                  title={removing === i ? l('Confirm removal', '削除を確定') : l('Remove', '削除')}
                  press={() => (removing === i ? void commit(maps.filter((x) => x !== m)) : confirm(i))}
                />
              </View>
              <Text style={{ color: c.muted, fontSize: 12 }}>{m.credit}</Text>
              {removing === i ? <Pill title={l('Cancel', 'キャンセル')} press={() => confirm(undefined)} /> : null}
            </View>
          ))}
          {lines ? (
            <>
              <Preview lines={clipped} />
              {input(l('Area name', '地域名'), name, title, 60)}
              {input(l('Attribution', '出典・ライセンス表記'), credit, attribute, 240)}
              <View style={wrap}>
                {[
                  l('West', '西端経度'),
                  l('South', '南端緯度'),
                  l('East', '東端経度'),
                  l('North', '北端緯度'),
                ].map((label, i) =>
                  input(label, limits[i], (v) => change(limits.map((x, j) => (i === j ? v : x))), 24),
                )}
              </View>
              <View style={wrap}>
                <Pill title={l('Full extent', '全範囲')} press={() => change(bounds(lines).map(String))} />
                <Pill title={l('Cancel', 'キャンセル')} press={() => set(undefined)} />
              </View>
              {!clipped.length ? (
                <Text style={{ color: c.muted }}>{l('No lines inside bounds', '範囲内に線がありません')}</Text>
              ) : !capacity ? (
                <Text style={{ color: c.muted }}>
                  {l('Reduce the area or remove a map', '範囲を狭めるか保存地域を削除してください')}
                </Text>
              ) : next.name && next.credit ? (
                <Pill
                  active
                  wide
                  title={l('Save area · ', '地域を保存 · ') + kb(sizeOf(next))}
                  press={() => void commit([...maps, next])}
                />
              ) : null}
            </>
          ) : (
            <Pill title={l('Import GeoJSON', 'GeoJSON を読み込む')} press={() => void pick()} />
          )}
        </>
      ) : null}
    </>
  );
}
