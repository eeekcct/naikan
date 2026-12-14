import { MapManager, MapProvider } from './offline-maps';
import { createContext, useContext, useMemo, useState, type ReactNode } from 'react';
import { Pressable, Text, View, useWindowDimensions } from 'react-native';
import type { Block } from '../core/reader-content';
import { Pill, Sheet, useLabel, wrap, row } from './controls';
import { useColors, SectionTitle, QuietRow } from './design';
import { verticalColumns, pageFor, upright, type Column } from './vertical';
const defaults = { theme: 0, scale: 1, serif: false, wide: false, margin: false, vertical: false, coast: false };
const Preferences = createContext({ prefs: defaults, update: (_p: Partial<typeof defaults>) => {} });
export function ReadingProvider({ children }: { children: ReactNode }) {
  const [prefs, set] = useState(defaults);
  return (
    <Preferences.Provider value={{ prefs, update: (patch) => set((old) => ({ ...old, ...patch })) }}>
      <MapProvider>{children}</MapProvider>
    </Preferences.Provider>
  );
}
export function useReadingStyle() {
  const { prefs: p, update } = useContext(Preferences),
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
export function ReadingOptions({ settings = false }: { settings?: boolean }) {
  const { p, update, font, bg } = useReadingStyle(),
    l = useLabel(),
    [open, set] = useState(false),
    [map, show] = useState(false),
    c = useColors();
  const label = l('Display and reading', '表示と読書');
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
        <Pill title="Aa" label={label} press={() => set(true)} />
      )}
      {open ? (
        <Sheet
          title={label}
          close={() => set(false)}
          footer={<Pill wide active title={l('Done', '完了')} press={() => set(false)} />}
        >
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
          <SectionTitle>{l('Text size', '文字サイズ')}</SectionTitle>
          <View style={wrap}>
            {[0.8, 1, 1.2, 1.4, 1.6, 1.8].map((scale) => (
              <Pill
                key={scale}
                title={Math.round(scale * 100) + '%'}
                active={Math.abs(scale - p.scale) < 0.01}
                press={() => update({ scale })}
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
  tap,
  paragraph,
}: {
  paragraph?: number;
  blocks: Block[];
  children: ReactNode;
  onVisible?: (i: number) => void;
  title?: string;
  tap?: () => void;
}) {
  const { p, bg, fg, font } = useReadingStyle(),
    l = useLabel();
  const { height, width, fontScale } = useWindowDimensions(),
    [measured, measure] = useState(0);
  const [anchor, set] = useState<Pick<Column, 'block' | 'start'>>();
  const size = Math.ceil(17 * p.scale * fontScale),
    step = Math.ceil(size * 1.27);
  const rows = Math.max(3, Math.floor((height - 345) / step));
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
  return (
    <View style={{ backgroundColor: bg, padding: p.margin ? 22 : 8, borderRadius: 8, gap: 14 }}>
      {data ? (
        <>
          <Pressable
            accessible={false}
            onPress={tap}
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
          </Pressable>
          <View style={{ ...row, justifyContent: 'space-between' }}>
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
          </View>
        </>
      ) : (
        <>
          {p.vertical ? (
            <Text style={{ color: fg }}>
              {l('Mixed content uses horizontal layout.', '図表などを含む章は横書きで表示します。')}
            </Text>
          ) : null}
          {p.vertical && title ? <Text style={{ ...font, fontWeight: '600' }}>{title}</Text> : null}
          <Pressable accessible={false} onPress={tap}>
            {children}
          </Pressable>
        </>
      )}
    </View>
  );
}
