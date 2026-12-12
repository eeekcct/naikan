import { StyleSheet, View } from 'react-native';
import { Copy, useColors } from './primitives';

export function PreviewBanner() {
  const c = useColors();
  return <View style={{ borderTopColor: c.line, borderTopWidth: StyleSheet.hairlineWidth, paddingTop: 14, marginTop: 20, gap: 1 }}>
    <Copy tone="accent" style={{ fontSize: 13, fontWeight: '800' }}>デモ · サンプル資料のみ</Copy>
    <Copy tone="soft" style={{ fontSize: 13, lineHeight: 20 }}>GitHub には接続していません。</Copy>
  </View>;
}