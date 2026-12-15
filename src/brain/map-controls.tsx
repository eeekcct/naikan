import { Pressable, View } from 'react-native';
import type { Dispatch, SetStateAction } from 'react';
import { Glyph, type GlyphName, useColors } from './design';
import { initialViewport, type Viewport } from './geographic';
import { useLanguage } from './language';

// Leave room for the floating controls when fitting the route. The background
// and panned lines can still extend across the entire map.
export const inset = 52;
const narrow = (width: number) => width < 242;
export const bottomInset = (width: number) => (narrow(width) ? 96 : inset);
export function MapControls({
  viewport,
  change,
  coast,
  toggleCoast,
  width,
}: {
  viewport: Viewport;
  change: Dispatch<SetStateAction<Viewport>>;
  coast?: boolean;
  toggleCoast?: () => void;
  width: number;
}) {
  const c = useColors(),
    { t } = useLanguage();
  const panel = {
    position: 'absolute',
    borderRadius: 13,
    overflow: 'hidden',
    borderWidth: 1,
    borderColor: c.line,
    backgroundColor: c.surface,
  } as const;
  function button(icon: GlyphName, label: string, onPress: () => void, disabled = false, selected?: boolean) {
    return (
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={t(label)}
        accessibilityState={{ disabled, selected }}
        aria-pressed={selected}
        disabled={disabled}
        onPress={onPress}
        style={({ pressed }) => ({
          width: 44,
          height: 44,
          alignItems: 'center',
          justifyContent: 'center',
          opacity: disabled ? 0.35 : 1,
          backgroundColor: pressed || selected ? c.accent : c.surface,
        })}
      >
        {({ pressed }) => <Glyph name={icon} color={pressed || selected ? c.onAccent : c.fg} size={22} />}
      </Pressable>
    );
  }
  const zoom = (factor: number) => () =>
    change((v) => ({ ...v, zoom: Math.min(8, Math.max(0.125, v.zoom * factor)) }));
  const pan = (x: number, y: number) => () =>
    change((v) => ({
      ...v,
      panX: Math.min(4, Math.max(-4, v.panX + x)),
      panY: Math.min(4, Math.max(-4, v.panY + y)),
    }));
  return (
    <>
      <View style={{ ...panel, right: 6, top: 6 }}>
        {button('zoomIn', 'Zoom in', zoom(2), viewport.zoom >= 8)}
        {button('zoomOut', 'Zoom out', zoom(0.5), viewport.zoom <= 0.125)}
        <View style={{ height: 1, marginHorizontal: 8, backgroundColor: c.line }} />
        {button('fit', 'Fit route', () => change(initialViewport))}
        {toggleCoast
          ? button('layers', coast ? 'Hide coastline' : 'Show coastline', toggleCoast, false, coast)
          : null}
      </View>
      <View
        style={{
          ...panel,
          bottom: 6,
          left: 6,
          flexDirection: 'row',
          flexWrap: 'wrap',
          width: narrow(width) ? 90 : 178,
        }}
      >
        {button('mapLeft', 'Map left', pan(-0.2, 0), viewport.panX <= -4)}
        {button('mapUp', 'Map up', pan(0, -0.2), viewport.panY <= -4)}
        {button('mapDown', 'Map down', pan(0, 0.2), viewport.panY >= 4)}
        {button('mapRight', 'Map right', pan(0.2, 0), viewport.panX >= 4)}
      </View>
    </>
  );
}
