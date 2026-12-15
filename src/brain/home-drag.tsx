import { useMemo, useState } from 'react';
import { Platform, PanResponder, View, Text } from 'react-native';
import { useColors } from './design';
import { row, useLabel } from './controls';
export function HomeDrag({ label, drop }: { label: string; drop: (delta: number) => void }) {
  const l = useLabel(),
    c = useColors(),
    [offset, set] = useState(0);
  const responder = useMemo(
    () =>
      PanResponder.create({
        onStartShouldSetPanResponder: () => true,
        onPanResponderTerminationRequest: () => false,
        onPanResponderMove: (_, g) => set(g.dy),
        onPanResponderTerminate: () => set(0),
        onPanResponderRelease: (_, g) => {
          set(0);
          drop(Math.round(g.dy / 110));
        },
      }),
    [drop],
  );
  return (
    <View
      style={{
        ...row,
        zIndex: offset ? 3 : 0,
        backgroundColor: offset ? c.fill : c.bg,
        transform: [{ translateY: offset }],
      }}
    >
      <View
        {...responder.panHandlers}
        accessibilityLabel={l('Drag to reorder', 'ドラッグで並べ替え')}
        style={{
          ...(Platform.OS === 'web' ? { touchAction: 'none' } : {}),
          width: 48,
          height: 44,
          justifyContent: 'center',
          alignItems: 'center',
        }}
      >
        <Text style={{ color: c.muted, fontSize: 22 }}>≡</Text>
      </View>
      <Text style={{ flex: 1, color: c.fg, fontWeight: '600' }}>{label}</Text>
    </View>
  );
}
