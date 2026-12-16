import {ReaderSurface,readerInsets} from './reader-overlay';
import { MapManager, MapProvider } from './offline-maps';
import { createContext, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Pressable, Text, View, useWindowDimensions } from 'react-native';
import type { Block } from '../core/reader-content';
import { Pill, Sheet, useLabel, wrap, row } from './controls';
import { useColors, SectionTitle, QuietRow } from './design';
import { verticalColumns, pageFor, upright, type Column } from './vertical';
import { loadReading, saveReading } from './reading-persistence';
import {
  decodeReaderPreferences,
  encodeReaderPreferences,
  readerDefaults,
  readerPreferenceKey,
} from './reader-preferences';

const defaults = { ...readerDefaults, coast: false };
type Patch = Partial<typeof defaults>;
const Preferences = createContext({ prefs: defaults, update: (_p: Patch) => {}, warning: false });

export function ReadingProvider({ children }: { children: ReactNode }) {
  const [prefs, set] = useState<typeof defaults>();
  const [warning, warn] = useState(false);
  const latest = useRef(defaults);
  const revision = useRef(0);
  useEffect(() => {
    let live = true;
    // Finish restoring before enabling controls or starting automatic saves.
    void loadReading(readerPreferenceKey).then(
      (raw) => {
        if (!live) return;
        latest.current = { ...defaults, ...decodeReaderPreferences(raw) };
        set(latest.current);
      },
      () => {
        if (live) {
          set(defaults);
          warn(true);
        }
      },
    );
    return () => {
      live = false;
      revision.current = 0;
    };
  }, []);
  function update(patch: Patch) {
    const next = { ...latest.current, ...patch };
    latest.current = next;
    set(next);
    if (patch.coast !== undefined) return;
    const current = ++revision.current;
    // Per-key serialization prevents rapid changes from overtaking each other.
    void saveReading(readerPreferenceKey, encodeReaderPreferences(next)).then(
      () => {
        if (current === revision.current) warn(false);
      },
      () => {
        if (current === revision.current) warn(true);
      },
    );
  }
  if (!prefs) return null;
  return (
    <Preferences.Provider value={{ prefs, update, warning }}>
      <MapProvider>{children}</MapProvider>
    </Preferences.Provider>
  );
}
export function useReadingStyle() {
  const { prefs: p, update, warning } = useContext(Preferences),
    c = useColors();
  const [bg, fg] = [
    [c.bg, c.fg],
    ['#ffffff', '#212322'],
    ['#f7efde', '#413a2e'],
    ['#181919', '#eeeeea'],
  ][p.theme];
  return {
    p,
    update,
    warning,
    bg,
    fg,
    font: {
      color: fg,
      fontSize: p.scale * 17,
      lineHeight: p.scale * (p.wide ? 35 : 29),
      fontFamily: p.serif ? 'serif' : undefined,
    },
  };
}
type PositionOption = { sessionOnly: boolean };
export function ReadingOptions({ settings = false, position }: { settings?: boolean; position?: PositionOption }) {
  const { p, update, font, bg, fg, warning } = useReadingStyle(),
    l = useLabel(),
    [open, set] = useState(false),
    [map, show] = useState(false),
    c = useColors();
  const label = l('Display and reading', '表示と読書');
  const percent = Math.round(p.scale * 100);
  function resize(delta: number) {
    update({ scale: Math.min(180, Math.max(80, percent + delta)) / 100 });
  }
  return (
    <>
      {settings ? (
        <>
          <QuietRow label={label} icon="book" onPress={() => set(true)} />
          <QuietRow label={l('Maps and offline', '地図とオフライン')} icon="layers" onPress={() => show(!map)} />
          {map ? (
            <>
              <Text style={{ color: c.muted }}>
                {l(
                  'Draw routes locally with an optional coastline or imported map. No map requests.',
                  'ルートは端末内で描画します。簡易海岸線や読み込んだ地図を重ねても、座標を外部に送りません。',
                )}
              </Text>
              <Pill
                title={l('Show coastline by default', '海岸線を標準で表示')}
                active={p.coast}
                press={() => update({ coast: !p.coast })}
              />
              <MapManager />
            </>
          ) : null}
        </>
      ) : (
        <Pressable accessibilityRole="button" accessibilityLabel={label} onPress={() => set(true)}
          style={{width:44,minHeight:48,alignItems:'center',justifyContent:'center'}}>
          <Text style={{fontSize:19,color:fg}}>Aa</Text>
        </Pressable>
      )}
      {open ? (
        <Sheet
          title={label}
          close={() => set(false)}
          footer={<Pill wide active title={l('Done', '完了')} press={() => set(false)} />}
        >
          {warning ? (
            <Text accessibilityRole="alert" style={{ color: c.fg }}>
              {l(
                'Reading settings could not be loaded or saved on this device.',
                'この端末で読書設定を読み込むか保存する際に問題が発生しました。',
              )}
            </Text>
          ) : null}
          <View style={{ backgroundColor: bg, borderRadius: 10, padding: p.margin ? 24 : 12 }}>
            {p.vertical ? (
              <View style={{ flexDirection: 'row-reverse', gap: p.wide ? 14 : 6 }}>
                {[l('Look', '夕暮れの空'), l('up.', 'を見上げた。')].map((v) => (
                  <Text
                    key={v}
                    style={{ ...font, textAlign: 'center', lineHeight: Math.ceil(font.fontSize * 1.3) }}
                  >
                    {upright(v)}
                  </Text>
                ))}
              </View>
            ) : (
              <Text style={font}>
                {l(
                  'The sun was setting. A soft breeze moved through the trees.',
                  '夕暮れの空を見上げた。木々の間を、涼しい風が通り抜けていく。',
                )}
              </Text>
            )}
          </View>
          <View style={{ ...row, gap: 10 }}>
            <Text style={{ color: c.fg, fontSize: 16, fontWeight: '600', flex: 1 }}>
              {l('Text size', '文字サイズ')}
            </Text>
            {[-10, 10].map((step) => (
              <View key={step} style={row}>
                {step > 0 ? (
                  <Text style={{ color: c.fg, fontVariant: ['tabular-nums'], minWidth: 50, textAlign: 'center' }}>
                    {percent}%
                  </Text>
                ) : null}
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={
                    step > 0
                      ? l('Increase text size', '文字を大きくする')
                      : l('Decrease text size', '文字を小さくする')
                  }
                  disabled={percent + step < 80 || percent + step > 180}
                  accessibilityState={{ disabled: percent + step < 80 || percent + step > 180 }}
                  onPress={() => resize(step)}
                  style={({ pressed }) => ({
                    backgroundColor: c.fill,
                    borderRadius: 12,
                    alignItems: 'center',
                    justifyContent: 'center',
                    minWidth: 48,
                    minHeight: 44,
                    opacity: percent + step < 80 || percent + step > 180 ? 0.4 : pressed ? 0.7 : 1,
                  })}
                >
                  <Text style={{ fontSize: step > 0 ? 18 : 15, color: c.fg }}>{step > 0 ? 'A＋' : 'A−'}</Text>
                </Pressable>
              </View>
            ))}
          </View>
          <View style={wrap}>
            {[80, 100, 120, 140, 160, 180].map((value) => (
              <Pill
                key={value}
                title={value + '%'}
                active={value === percent}
                press={() => update({ scale: value / 100 })}
              />
            ))}
          </View>
          {settings || position ? (
            <View
              style={{
                ...row,
                borderColor: c.line,
                borderTopWidth: 1,
                borderBottomWidth: 1,
                paddingVertical: 12,
                gap: 12,
              }}
            >
              <View style={{ flex: 1, gap: 4 }}>
                <Text style={{ color: c.fg, fontSize: 15, fontWeight: '500' }}>
                  {l('Auto-save reading position', '読書位置の自動保存')}
                </Text>
                <Text style={{ color: c.muted, fontSize: 12 }}>
                  {settings
                    ? l('All books · GitHub positions last only while this Brain is open', '全作品に適用。GitHubの読書位置はこのBrainを開いている間のみ保持')
                    : position?.sessionOnly
                      ? l('Only while this Brain is open', 'この Brain を開いている間のみ')
                      : l('Save on this device as you read', '読み進めた位置をこの端末に保存')}
                </Text>
              </View>
              <Pressable
                accessibilityRole="switch"
                accessibilityLabel={l('Auto-save reading position', '読書位置の自動保存')}
                aria-checked={p.autoSave}
                onPress={() => update({ autoSave: !p.autoSave })}
                style={{ minHeight: 44, justifyContent: 'center' }}
              >
                <View
                  style={{
                    width: 48,
                    height: 28,
                    borderRadius: 14,
                    padding: 3,
                    backgroundColor: p.autoSave ? c.accent : c.line,
                    alignItems: p.autoSave ? 'flex-end' : 'flex-start',
                  }}
                >
                  <View
                    style={{
                      width: 22,
                      height: 22,
                      borderRadius: 11,
                      backgroundColor: p.autoSave ? c.onAccent : c.surface,
                    }}
                  />
                </View>
              </Pressable>
            </View>
          ) : null}
          <SectionTitle>{l('Page', 'ページ')}</SectionTitle>
          <View style={wrap}>
            {[l('System', '端末'), l('White', '白'), l('Paper', '生成り'), l('Black', '黒')].map(
              (title, theme) => (
                <Pill key={theme} title={title} active={p.theme === theme} press={() => update({ theme })} />
              ),
            )}
          </View>
          <View style={wrap}>
            {[false, true].map((vertical) => (
              <Pill
                key={String(vertical)}
                title={vertical ? l('Vertical', '縦書き') : l('Horizontal', '横書き')}
                active={p.vertical === vertical}
                press={() => update({ vertical })}
              />
            ))}
          </View>
          <View style={wrap}>
            <Pill title={l('Serif', '明朝体')} active={p.serif} press={() => update({ serif: !p.serif })} />
            <Pill
              title={l('Extra spacing', '行間を広く')}
              active={p.wide}
              press={() => update({ wide: !p.wide })}
            />
            <Pill
              title={l('Wide margins', '余白を広く')}
              active={p.margin}
              press={() => update({ margin: !p.margin })}
            />
          </View>
        </Sheet>
      ) : null}
    </>
  );
}
export function Prose({
  blocks,
  children,
  onVisible,
  title,
  paragraph,
}: {
  paragraph?: number;
  blocks: Block[];
  children: ReactNode;
  onVisible?: (i: number) => void;
  title?: string;
}) {
  const { p, bg, fg, font } = useReadingStyle(),
    l = useLabel();
  const { height, width, fontScale } = useWindowDimensions(),
    [measured, measure] = useState(0);
  const [anchor, set] = useState<Pick<Column, 'block' | 'start'>>();
  const size = Math.ceil(17 * p.scale * fontScale),
    step = Math.ceil(size * 1.27);
  const surface=useContext(ReaderSurface);
  const padding=p.margin?22:8;
  const viewport = surface?.height || height - readerInsets.progress;
  const available = viewport - readerInsets.top - (readerInsets.bottom - readerInsets.progress);
  const rows = Math.max(3, Math.floor((available - 2 * padding) / step));
  const cols = Math.max(1, Math.floor((measured || width - 96) / (size * (p.wide ? 2.1 : 1.75))));
  const data = useMemo(() => {
    if (!p.vertical) return;
    const heading: Block[] = title
      ? [
          {
            kind: 'heading',
            heading: { id: 'chapter', text: title, level: 1 },
            inlines: [{ kind: 'text', text: title }],
          },
        ]
      : [];
    return verticalColumns([...heading, ...blocks], rows);
  }, [p.vertical, blocks, rows, title]);
  if (!p.vertical && anchor) set(undefined);
  const position =
    anchor ?? (paragraph === undefined ? undefined : data?.find((col) => col.paragraph === paragraph));
  const at = data ? pageFor(data, cols, position) : 0,
    pages = data ? Math.ceil(data.length / cols) : 0;
  function go(page: number) {
    const first = data?.[page * cols];
    if (!first) return;
    set({ block: first.block, start: first.start });
    const n = data?.slice(page * cols, (page + 1) * cols).find((x) => x.paragraph !== undefined)?.paragraph;
    if (n !== undefined) onVisible?.(n);
  }
  useLayoutEffect(()=>{
    if(!surface||!data)return;
    surface.pages({index:at,count:pages,go});
    return ()=>surface.pages(null);
  });
  return (
    <View style={{ backgroundColor: bg, padding, borderRadius: 8, gap: 14 }}>
      {data ? (
        <>
          <View
            onLayout={(e) => measure(e.nativeEvent.layout.width)}
            style={{ flexDirection: 'row-reverse', minHeight: rows * step }}
          >
            {data.slice(at * cols, (at + 1) * cols).map((col) => (
              <Text
                key={col.block + ':' + col.start}
                accessibilityLabel={col.text}
                allowFontScaling={false}
                style={{
                  width: (100 / cols + '%') as `${number}%`,
                  textAlign: 'center',
                  color: fg,
                  fontWeight: col.heading ? '700' : '400',
                  fontSize: size,
                  lineHeight: step,
                  fontFamily: p.serif || col.heading ? 'serif' : undefined,
                }}
              >
                {upright(col.text)
                  .split('\n')
                  .map((glyph, i) => (
                    <Text
                      key={i}
                      style={/^[0-9]{2}$/.test(glyph) ? { fontSize: Math.ceil(size * 0.72) } : undefined}
                    >
                      {i ? '\n' : ''}
                      {glyph}
                    </Text>
                  ))}
              </Text>
            ))}
          </View>
          {!surface ? <View style={{ ...row, justifyContent: 'space-between' }}>
            {at + 1 < pages ? (
              <Pill title="←" label={l('Next page', '次のページ')} press={() => go(at + 1)} />
            ) : (
              <View />
            )}
            <Text style={{ color: fg }}>
              {at + 1} / {pages}
            </Text>
            {at > 0 ? (
              <Pill title="→" label={l('Previous page', '前のページ')} press={() => go(at - 1)} />
            ) : (
              <View />
            )}
          </View> : null}
        </>
      ) : (
        <>
          {p.vertical ? (
            <Text style={{ color: fg }}>
              {l('Mixed content uses horizontal layout.', '図表などを含む章は横書きで表示します。')}
            </Text>
          ) : null}
          {p.vertical && title ? <Text style={{ ...font, fontWeight: '600' }}>{title}</Text> : null}
          <View>{children}</View>
        </>
      )}
    </View>
  );
}
