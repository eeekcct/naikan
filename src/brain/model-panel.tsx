import { GLView, type ExpoWebGLRenderingContext } from 'expo-gl';
import { useEffect, useRef, useState } from 'react';
import { Text, View, type GestureResponderEvent } from 'react-native';
import { Pill, useLabel, wrap } from './controls';
import { QuietRow, useColors } from './design';
import { useOpenObject } from './tab-history-context';
import { binding, loadPreview, scene, state, type Preview } from './model-preview';
import { renderer, initialCamera, type Settings } from './model-renderer';
import { canonical, current, list, str, type Brain, type Obj } from './model';
import { num } from './glb';
import type { ModelFilePin } from './recipe-pin';

function Canvas({
  preview,
  settings,
  fail,
}: {
  preview: Preview;
  settings: Settings[];
  fail: () => void;
}) {
  const l = useLabel(),
    camera = useRef(initialCamera),
    last = useRef({ x: 0, y: 0 }),
    frame = useRef<number | undefined>(undefined);
  const engine = useRef<ReturnType<typeof renderer> | undefined>(undefined),
    context = useRef<ExpoWebGLRenderingContext | undefined>(undefined);
  const currentSettings = useRef(settings);
  function paint() {
    if (frame.current !== undefined) return;
    frame.current = requestAnimationFrame(() => {
      frame.current = undefined;
      try {
        engine.current?.draw(camera.current, currentSettings.current);
        context.current?.endFrameEXP();
      } catch {
        fail();
      }
    });
  }
  useEffect(() => {
    currentSettings.current = settings;
    paint();
  });
  useEffect(
    () => () => {
      if (frame.current !== undefined) cancelAnimationFrame(frame.current);
      frame.current = undefined;
      engine.current?.dispose();
      engine.current = undefined;
      context.current = undefined;
    },
    [],
  );
  function move({ nativeEvent: { pageX: x, pageY: y } }: GestureResponderEvent) {
    const c = camera.current;
    camera.current = {
      ...c,
      yaw: c.yaw + (x - last.current.x) * 0.012,
      pitch: Math.min(1.57, Math.max(-1.57, c.pitch + (y - last.current.y) * 0.012)),
    };
    last.current = { x, y };
    paint();
  }
  function zoom(z: number) {
    const c = camera.current;
    camera.current = { ...c, zoom: Math.min(12, Math.max(0.35, c.zoom * z)) };
    paint();
  }
  return (
    <>
      <View
        onLayout={paint}
        style={{ height: 300, backgroundColor: '#e0e5eb' }}
        onStartShouldSetResponder={() => true}
        onMoveShouldSetResponder={() => true}
        onResponderTerminationRequest={() => false}
        onResponderGrant={(e) => {
          last.current = { x: e.nativeEvent.pageX, y: e.nativeEvent.pageY };
        }}
        onResponderMove={move}
      >
        <GLView
          style={{ flex: 1 }}
          msaaSamples={0}
          onContextCreate={(gl) => {
            try {
              engine.current?.dispose();
              context.current = gl;
              engine.current = renderer(gl, preview);
              paint();
            } catch {
              fail();
            }
          }}
        />
      </View>
      <View style={wrap}>
        <Pill title="−" label={l('Zoom out', '縮小')} press={() => zoom(0.8)} />
        <Pill title="＋" label={l('Zoom in', '拡大')} press={() => zoom(1.25)} />
        <Pill
          title={l('Top', '上面')}
          press={() => {
            camera.current = { yaw: 0, pitch: Math.PI / 2, zoom: 1 };
            paint();
          }}
        />
        <Pill
          title={l('View from X', 'X軸から')}
          press={() => {
            camera.current = { yaw: Math.PI / 2, pitch: 0, zoom: 1 };
            paint();
          }}
        />
        <Pill
          title={l('View from Z', 'Z軸から')}
          press={() => {
            camera.current = { yaw: 0, pitch: 0, zoom: 1 };
            paint();
          }}
        />
        <Pill
          title={l('Reset view', '視点を戻す')}
          press={() => {
            camera.current = initialCamera;
            paint();
          }}
        />
      </View>
    </>
  );
}

type PartLink = { component: string; part: string; label: string; description?: string };
function Viewer({
  preview,
  links: designLinks,
  focus,
  showParts,
}: {
  preview: Preview;
  links?: PartLink[];
  focus?: string;
  showParts?: boolean;
}) {
  const available = new Set(preview.placements[0].map.parts.map((p) => p.id));
  const mapped = designLinks?.filter((link) => available.has(link.part));
  const focused = focus ? mapped?.filter((link) => link.component === focus) : undefined;
  const [settings, set] = useState<Settings[]>(() =>
    preview.placements.map((p) => ({
      pose: p.initial,
      solo: focused?.length === 1 ? focused[0].part : undefined,
    })),
  );
  const [index, select] = useState(0),
    [tab, choose] = useState(mapped?.length || (showParts && available.size) ? 1 : 0),
    [error, failed] = useState(false);
  const p = preview.placements[index],
    { pose, solo } = settings[index],
    open = useOpenObject(),
    c = useColors(),
    l = useLabel();
  function update(value: Settings) {
    set((all) => all.map((x, i) => (i === index ? value : x)));
  }
  const selected = p.map.parts.find((part) => part.id === solo);
  const inherited = [];
  let parent = selected?.parent;
  while (parent) {
    const a = p.map.parts.find((part) => part.id === parent);
    if (!a) break;
    inherited.push(...a.links);
    parent = a.parent;
  }
  const links = [...new Set([...(selected?.links ?? []), ...inherited])];
  const visible = solo ? state(p, pose).visible : undefined;
  const hiddenSolo = visible && !p.geometry.draws.some((d) => visible(d.key, solo));
  return (
    <>
      {preview.partial ? (
        <Text style={{ color: c.muted }}>
          {l(
            'Some placements are unavailable.',
            '一部の配置は版や対応形式を確認できず省略しました。',
          )}
        </Text>
      ) : null}
      {preview.badMap ? (
        <Text style={{ color: c.muted }}>
          {l('Part map unavailable.', '部位表を確認できないため形状のみ表示します。')}
        </Text>
      ) : null}
      {mapped && mapped.length !== designLinks?.length ? (
        <Text style={{ color: c.muted }}>
          {l('Some part links are unavailable.', '一部の部位対応を確認できません。')}
        </Text>
      ) : null}
      {error ? (
        <Text style={{ color: c.fg }}>
          {l('Rendering unavailable.', 'この端末では描画できません。')}
        </Text>
      ) : (
        <>
          <Text style={{ color: c.muted }}>
            {l('Drag to rotate · simplified lighting', 'ドラッグで回転 · 簡易ライティング')}
          </Text>
          <Canvas preview={preview} settings={settings} fail={() => failed(true)} />
        </>
      )}
      {preview.placements.length > 1 ? (
        <View style={wrap}>
          {preview.placements.map((v, i) => (
            <Pill
              key={i}
              active={index === i}
              title={v.path.split('/').slice(1).join(' / ')}
              press={() => select(i)}
            />
          ))}
        </View>
      ) : null}
      <View style={wrap}>
        {[
          l('Layers', '表示'),
          l('Isolate part', '部位'),
          l('Controls', '可動'),
          l('Finish', '外観'),
        ].map((title, i) =>
          [
            p.map.groups.length,
            p.map.parts.length,
            !p.pose && p.controls.length,
            p.variants.length,
          ][i] ? (
            <Pill key={i} title={title} active={tab === i} press={() => choose(i)} />
          ) : null,
        )}
        <Pill title={l('Reset', '初期状態')} press={() => update({ pose: p.initial })} />
      </View>
      {tab === 0 ? (
        <View style={wrap}>
          {p.map.groups.map((g) => {
            const on = pose.visible.get(g.id) ?? g.visible;
            return (
              <Pill
                key={g.id}
                title={g.label}
                active={on}
                press={() =>
                  update({ pose: { ...pose, visible: new Map(pose.visible).set(g.id, !on) } })
                }
              />
            );
          })}
        </View>
      ) : null}
      {tab === 1 ? (
        <>
          {focused?.length ? (
            <View style={wrap}>
              {focused.map((link) => (
                <Pill
                  key={link.part}
                  title={p.map.parts.find((part) => part.id === link.part)!.label}
                  active={solo === link.part}
                  press={() => update({ pose, solo: link.part })}
                />
              ))}
            </View>
          ) : null}
          {mapped
            ?.filter((link) => link.part === solo)
            .map((link) => (
              <Text key={link.component} style={{ color: c.fg }}>
                {link.label}
                {link.description ? ' · ' + link.description : ''}
              </Text>
            ))}
          {hiddenSolo ? (
            <Text style={{ color: c.muted }}>
              {l(
                'Hidden by a layer. Enable it in Layers.',
                '表示グループで非表示になっています。「表示」で切り替えてください。',
              )}
            </Text>
          ) : null}
          {selected ? (
            <Text style={{ color: c.fg }}>
              {l('Isolated', '単独表示')} · {selected.label}
            </Text>
          ) : null}
          {links.map((o) => (
            <QuietRow
              key={o.id}
              label={o.title}
              detail={
                selected?.links.includes(o)
                  ? l('Part reference', '部位の参照先')
                  : l('Parent reference', '親部位の参照先')
              }
              onPress={() => open(o.id)}
            />
          ))}
          <View style={wrap}>
            <Pill active={!solo} title={l('All', '全体')} press={() => update({ pose })} />
            {p.map.parts.map((part) => (
              <Pill
                key={part.id}
                title={[
                  part.label,
                  ...(mapped
                    ?.filter((link) => link.part === part.id)
                    .map((link) => link.label)
                    .filter((label) => label !== part.label) ?? []),
                ].join(' · ')}
                active={solo === part.id}
                press={() => update({ pose, solo: part.id === solo ? undefined : part.id })}
              />
            ))}
          </View>
        </>
      ) : null}
      {tab === 2 && !p.pose
        ? p.controls.map((ctrl) => {
            const id = str(ctrl.id),
              value = pose.values.get(id) ?? num(ctrl.default),
              lo = num(ctrl.min),
              hi = num(ctrl.max);
            const adjust = (v: number) =>
              update({
                solo,
                pose: {
                  ...pose,
                  values: new Map(pose.values).set(id, Math.min(hi, Math.max(lo, v))),
                },
              });
            return (
              <View key={id} style={{ gap: 4 }}>
                <Text style={{ color: c.fg }}>
                  {str(ctrl.label)}　{Number(value.toFixed(3))} {str(ctrl.unit)}
                </Text>
                <View style={wrap}>
                  {[lo, value - (hi - lo) / 12, num(ctrl.default), value + (hi - lo) / 12, hi].map(
                    (v, j) => (
                      <Pill
                        key={j}
                        title={[String(lo), '−', l('Default', '戻す'), '＋', String(hi)][j]}
                        press={() => adjust(v)}
                      />
                    ),
                  )}
                </View>
              </View>
            );
          })
        : null}
      {tab === 3 ? (
        <View style={wrap}>
          <Pill
            title={l('Base', '標準')}
            active={!pose.variant}
            press={() => update({ solo, pose: { ...pose, variant: undefined } })}
          />
          {p.variants.map((v) => (
            <Pill
              key={str(v.id)}
              title={str(v.id)}
              active={v.id === pose.variant}
              press={() => update({ solo, pose: { ...pose, variant: str(v.id) } })}
            />
          ))}
        </View>
      ) : null}
    </>
  );
}
export function ModelPreview({
  b,
  o,
  revision,
  pin,
  links,
  focus,
}: {
  b: Brain;
  o: Obj;
  revision?: number;
  pin?: ModelFilePin;
  links?: PartLink[];
  focus?: string;
}) {
  const [data, set] = useState<Preview>(),
    [error, failed] = useState(false),
    c = useColors(),
    l = useLabel();
  useEffect(() => {
    const controller = new AbortController(),
      session = b.source.modelSession;
    function stop() {
      controller.abort();
      set(undefined);
      failed(true);
    }
    session?.addEventListener('abort', stop);
    loadPreview(b, o, controller.signal, revision, pin).then(
      (value) => {
        if (!controller.signal.aborted) set(value);
      },
      () => {
        if (!controller.signal.aborted) failed(true);
      },
    );
    return () => {
      session?.removeEventListener('abort', stop);
      controller.abort();
    };
  }, [b, o, revision, pin]);
  if (error)
    return (
      <Text style={{ color: c.fg }}>
        {pin
          ? l(
              'Could not verify this edition and file.',
              '指定版とファイルの一致を確認できませんでした。',
            )
          : l(
              'Could not verify or render the model. Other content is available.',
              'モデルを取得・検証できませんでした。形式や容量、接続を確認してください。',
            )}
      </Text>
    );
  if (!data)
    return (
      <Text accessibilityLiveRegion="polite" style={{ color: c.muted }}>
        {l('Loading and checking model…', 'モデルを読み込んで照合しています…')}
      </Text>
    );
  return (
    <Viewer
      preview={data}
      links={links}
      focus={focus}
      showParts={!!pin && pin.path === data.placements[0].binding.parts}
    />
  );
}
export function ModelPanel({ b, o }: { b: Brain; o: Obj }) {
  const l = useLabel(),
    [show, toggle] = useState(false),
    open = useOpenObject();
  if (!current(b, o)) return null;
  const d = binding(o);
  if (!d && !scene(o)) return null;
  const targets = new Set(
    list(d?.materials ?? [])
      .map((m) => m.target)
      .filter(Boolean),
  );
  const related = o.relations
    .filter((r) => r.type === 'references' && (r.target === d?.subject || targets.has(r.target)))
    .map((r) => canonical(b, r.target));
  return (
    <View style={{ gap: 10 }}>
      <Pill
        wide
        active
        title={show ? l('Close 3D', '3Dを閉じる') : l('Open 3D', '3Dを開く')}
        press={() => toggle(!show)}
      />
      {show ? <ModelPreview b={b} o={o} /> : null}
      {related.map((t) =>
        t?.status === 'active' ? (
          <QuietRow
            key={t.id}
            label={t.title}
            detail={t.id === d?.subject ? l('Subject', '表現対象') : l('Material', '材質')}
            onPress={() => open(t.id)}
          />
        ) : null,
      )}
    </View>
  );
}
