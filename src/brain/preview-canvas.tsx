import { useState } from 'react';
import { ScrollView, View } from 'react-native';
import { Image } from 'expo-image';
import { useColors } from './design';
import { Pill, useLabel, wrap } from './controls';
import { Note } from './viewer-controls';

export function PreviewCanvas({
  uri,
  width,
  height,
  label,
  fail,
  drawing = false,
}: {
  uri: string;
  width: number;
  height: number;
  label: string;
  fail: () => void;
  drawing?: boolean;
}) {
  const [scale, zoom] = useState<number | 'pixels'>(1),
    [space, measure] = useState(0),
    c = useColors(),
    l = useLabel();
  const fit = Math.min(space, (600 * width) / height);
  const levels: (number | 'pixels')[] = [1, 1.5, 2];
  // Allow a reader to inspect small annotations at the original resolution.
  // The validated source bounds the extra zoom levels, even on a wide tablet.
  if (drawing && fit > 0 && width > fit * 2) {
    if (width > fit * 4.5) levels.push(4);
    levels.push('pixels');
  }
  const level = levels.includes(scale) ? scale : 1;
  const frame = level === 'pixels' ? width : fit * level;
  return (
    <View style={{ gap: 10 }} onLayout={(e) => measure(e.nativeEvent.layout.width)}>
      <View style={{ ...wrap, justifyContent: 'space-between' }}>
        <Note>
          {width} × {height}
        </Note>
        <View style={wrap}>
          {levels.map((z) => (
            <Pill
              key={z}
              title={z === 1 ? l('Fit', '全体') : z === 'pixels' ? '1:1 px' : z + '×'}
              active={level === z}
              press={() => zoom(z)}
            />
          ))}
        </View>
      </View>
      {space > 0 ? (
        <ScrollView
          key={scale}
          horizontal
          style={{ borderRadius: 12, backgroundColor: c.quiet }}
          contentContainerStyle={{ minWidth: '100%', justifyContent: 'center' }}
        >
          <Image
            source={{ uri }}
            cachePolicy="none"
            autoplay={false}
            contentFit="contain"
            accessibilityLabel={label}
            style={{ width: frame, height: (frame * height) / width }}
            onError={fail}
          />
        </ScrollView>
      ) : null}
    </View>
  );
}
