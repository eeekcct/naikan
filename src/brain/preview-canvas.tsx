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
}: {
  uri: string;
  width: number;
  height: number;
  label: string;
  fail: () => void;
}) {
  const [scale, zoom] = useState(1),
    [space, measure] = useState(0),
    c = useColors(),
    l = useLabel();
  const frame = Math.min(space, (600 * width) / height) * scale;
  return (
    <View style={{ gap: 10 }} onLayout={(e) => measure(e.nativeEvent.layout.width)}>
      <View style={{ ...wrap, justifyContent: 'space-between' }}>
        <Note>
          {width} × {height}
        </Note>
        <View style={wrap}>
          {[1, 1.5, 2].map((z) => (
            <Pill
              key={z}
              title={z === 1 ? l('Fit', '全体') : z + '×'}
              active={scale === z}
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
