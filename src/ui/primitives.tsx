import { router, type Href } from 'expo-router';
import type { ReactNode } from 'react';
import { Platform, Pressable, ScrollView, StyleSheet, Text, View, useColorScheme, type TextStyle, type ViewStyle } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import type { Access, ContentStatus, Entry, Kind } from './port';

const light = { bg: '#f5f5ef', panel: '#fffefa', ink: '#1c2722', soft: '#526159', line: '#d3dbd2', accent: '#21593f', tint: '#e4eee5', onAccent: '#ffffff', warn: '#86411e', warning: '#faecdf' };
const dark: typeof light = { bg: '#141b17', panel: '#1c2620', ink: '#edf3ed', soft: '#afbeb3', line: '#3b4d40', accent: '#a8d8b6', tint: '#293d30', onAccent: '#14271a', warn: '#f1ba99', warning: '#382b22' };
export const useColors = () => useColorScheme() === 'dark' ? dark : light;
const sans = Platform.select({ web: 'system-ui, "Hiragino Sans", "Yu Gothic", "Noto Sans CJK JP", sans-serif', default: undefined });
const serif = Platform.select({ web: '"Hiragino Mincho ProN", "Yu Mincho", "Noto Serif CJK JP", serif', ios: 'HiraginoMincho-W3', android: 'serif' });
export const typeface = serif;
export function Copy({ children, tone = 'ink', style, heading = false }: { children: ReactNode; tone?: keyof typeof light; style?: TextStyle; heading?: boolean }) {
  const c = useColors();
  return <Text accessibilityRole={heading ? 'header' : undefined} style={[styles.text, { color: c[tone] }, style]}>{children}</Text>;
}
export type Glyph = 'home' | 'back' | 'next' | 'search' | 'folder' | 'book' | 'settings' | 'file' | 'lock' | 'info' | 'list' | 'type' | 'close' | 'check' | 'image' | 'table';
export function Icon({ name, color }: { name: Glyph; color: string }) {
  const line: ViewStyle = { backgroundColor: color, borderRadius: 2, position: 'absolute' };
  const box: ViewStyle = { borderColor: color, borderWidth: 1.65, position: 'absolute', borderRadius: 2 };
  const mark = (style: ViewStyle) => <View style={[line, style]} />;
  const frame = (style: ViewStyle) => <View style={[box, style]} />;
  return <View accessible={false} aria-hidden style={{ width: 22, height: 22 }}>
    {name === 'home' && <>{frame({ left: 4, top: 9, width: 14, height: 11, borderTopWidth: 0 })}{frame({ left: 5, top: 4, width: 12, height: 12, borderBottomWidth: 0, borderRightWidth: 0, transform: [{ rotate: '45deg' }] })}{frame({ left: 9, top: 12, width: 4, height: 7, borderBottomWidth: 0 })}</>}
    {(name === 'back' || name === 'next') && <>{mark({ top: 10, left: 4, width: 14, height: 1.7 })}{frame({ width: 8, height: 8, left: name === 'back' ? 4 : 10, top: 7, borderRightWidth: 0, borderBottomWidth: 0, transform: [{ rotate: name === 'back' ? '-45deg' : '135deg' }] })}</>}
    {name === 'search' && <>{frame({ width: 13, height: 13, left: 2, top: 2, borderRadius: 9 })}{mark({ width: 8, height: 1.8, left: 12, top: 15, transform: [{ rotate: '45deg' }] })}</>}
    {name === 'folder' && <>{frame({ width: 8, height: 6, left: 2, top: 4, borderBottomWidth: 0 })}{frame({ width: 18, height: 12, left: 2, top: 7 })}</>}
    {name === 'book' && <>{frame({ width: 8, height: 15, left: 3, top: 3 })}{frame({ width: 8, height: 15, left: 11, top: 3 })}{mark({ width: 4, height: 1.6, left: 5, top: 8 })}{mark({ width: 4, height: 1.6, left: 13, top: 8 })}</>}
    {name === 'settings' && <>{mark({ width: 16, height: 1.5, left: 3, top: 6 })}{mark({ width: 16, height: 1.5, left: 3, top: 15 })}{mark({ width: 2, height: 7, left: 8, top: 3.4 })}{mark({ width: 2, height: 7, left: 14, top: 12.4 })}</>}
    {name === 'file' && <>{frame({ width: 14, height: 17, left: 4, top: 2.5 })}{mark({ width: 8, height: 1.5, left: 7, top: 8 })}{mark({ width: 6, height: 1.5, left: 7, top: 12 })}</>}
    {name === 'lock' && <>{frame({ width: 14, height: 10, left: 4, top: 10 })}{frame({ width: 8, height: 9, left: 7, top: 3, borderBottomWidth: 0, borderTopLeftRadius: 6, borderTopRightRadius: 6 })}{mark({ width: 2, height: 3, left: 10, top: 13 })}</>}
    {name === 'list' && [5, 10, 15].map(top => <View key={top}>{mark({ width: 2, height: 2, left: 3, top })}{mark({ width: 12, height: 1.65, left: 7, top })}</View>)}
    {name === 'image' && <>{frame({ width: 16, height: 14, left: 3, top: 4 })}{mark({ width: 3, height: 3, left: 7, top: 7 })}{frame({ width: 7, height: 7, left: 9, top: 10, borderRightWidth: 0, borderBottomWidth: 0, transform: [{ rotate: '45deg' }] })}</>}
    {name === 'table' && <>{frame({ width: 16, height: 15, left: 3, top: 4 })}{mark({ width: 15, height: 1.5, left: 3, top: 9 })}{mark({ width: 1.5, height: 9, left: 10, top: 9 })}</>}
    {name === 'close' && <>{mark({ width: 15, height: 1.6, left: 3.5, top: 10, transform: [{ rotate: '45deg' }] })}{mark({ width: 15, height: 1.6, left: 3.5, top: 10, transform: [{ rotate: '-45deg' }] })}</>}
    {name === 'check' && <>{mark({ width: 7, height: 1.7, left: 4, top: 12, transform: [{ rotate: '45deg' }] })}{mark({ width: 12, height: 1.7, left: 7, top: 10, transform: [{ rotate: '-45deg' }] })}</>}
    {name === 'info' && <>{frame({ width: 16, height: 16, left: 3, top: 3, borderRadius: 9 })}{mark({ width: 2, height: 2, left: 10, top: 6.5 })}{mark({ width: 2, height: 4.5, left: 10, top: 10 })}</>}
    {name === 'type' && <Text numberOfLines={1} style={{ color, fontSize: 14, fontWeight: '700', lineHeight: 22, textAlign: 'center' }}>Aa</Text>}
  </View>;
}

type ActionProps = { label: string; onPress: () => void; icon?: Glyph; variant?: 'primary' | 'plain' | 'pill' | 'icon'; selected?: boolean; disabled?: boolean; style?: ViewStyle };
export function Action({ label, onPress, icon, variant = 'plain', selected, disabled, style }: ActionProps) {
  const c = useColors();
  const color = variant === 'primary' ? c.onAccent : selected ? c.accent : c.ink;
  return <Pressable accessibilityRole="button" accessibilityLabel={label} accessibilityState={{ disabled, selected }} disabled={disabled} onPress={onPress}
    style={({ pressed }) => [styles.action, { opacity: disabled ? 0.48 : pressed ? 0.73 : 1, backgroundColor: variant === 'primary' ? c.accent : selected ? c.tint : 'transparent', borderColor: selected ? c.accent : c.line, borderWidth: variant === 'pill' ? 1 : 0, paddingHorizontal: variant === 'icon' ? 10 : 13 }, style]}>
    {icon && <Icon name={icon} color={color} />}
    {variant !== 'icon' && <Copy style={{ color, fontWeight: '700', flexShrink: 1 }}>{label}</Copy>}
  </Pressable>;
}
export function Header({ title, fallback = '/' }: { title: string; fallback?: Href }) {
  const c = useColors();
  return <View style={[styles.header, { borderBottomColor: c.line }]}>
    <View style={styles.headerInner}>
      <Action variant="icon" icon="back" label="戻る" onPress={() => router.canGoBack() ? router.back() : router.replace(fallback)} />
      <Copy heading style={{ fontSize: 16, fontWeight: '800', flex: 1, textAlign: 'center' }}>{title}</Copy>
      <Action variant="icon" icon="home" label="ホーム" onPress={() => router.dismissTo('/')} />
    </View>
  </View>;
}
export function Screen({ children, title, fallback, fixed = false }: { children: ReactNode; title?: string; fallback?: Href; fixed?: boolean }) {
  const c = useColors();
  return <SafeAreaView edges={['left', 'right', 'top', 'bottom']} style={{ flex: 1, backgroundColor: c.bg }}>
    {title && <Header title={title} fallback={fallback} />}
    {fixed ? children : <ScrollView keyboardShouldPersistTaps="handled" style={{ flex: 1 }} contentContainerStyle={styles.page}><View style={styles.column}>{children}</View></ScrollView>}
  </SafeAreaView>;
}
export function Section({ title, children, note }: { title: string; children: ReactNode; note?: string }) {
  return <View style={{ gap: 11, marginTop: 24 }}><Copy heading style={styles.section}>{title}</Copy>{note && <Copy tone="soft">{note}</Copy>}{children}</View>;
}
export function Intro({ label, title, detail }: { label: string; title: string; detail?: string }) {
  return <View style={{ gap: 8, paddingTop: 4 }}>
    <Copy tone="accent" style={styles.kicker}>{label}</Copy>
    <Copy heading style={{ fontSize: 29, fontWeight: '800', lineHeight: 39 }}>{title}</Copy>
    {detail && <Copy tone="soft">{detail}</Copy>}
  </View>;
}
export function Group({ children }: { children: ReactNode }) {
  const c = useColors();
  return <View style={{ backgroundColor: c.panel, borderColor: c.line, borderWidth: 1, borderRadius: 14, overflow: 'hidden' }}>{children}</View>;
}
export function Row({ title, detail, meta, icon, onPress, label, first = false, selected }: { title: string; detail?: string; meta?: string; icon?: Glyph; onPress: () => void; label?: string; first?: boolean; selected?: boolean }) {
  const c = useColors();
  return <Pressable accessibilityRole="button" accessibilityLabel={label ?? title} accessibilityHint={detail} accessibilityState={{ selected }} onPress={onPress} style={({ pressed }) => [styles.row, { borderColor: c.line, borderTopWidth: first ? 0 : StyleSheet.hairlineWidth, backgroundColor: pressed || selected ? c.tint : c.panel }]}>
    {icon && <View style={[styles.tile, { backgroundColor: c.tint }]}><Icon name={icon} color={c.accent} /></View>}
    <View style={{ flex: 1, minWidth: 0, gap: 3 }}>
      {meta && <Copy tone="accent" style={{ fontSize: 12, lineHeight: 17, fontWeight: '700' }}>{meta}</Copy>}
      <Copy style={{ fontSize: 16, lineHeight: 23, fontWeight: '700' }}>{title}</Copy>
      {detail && <Copy tone="soft" style={{ fontSize: 13, lineHeight: 19 }}>{detail}</Copy>}
    </View>
    <Icon name={selected ? 'check' : 'next'} color={c.soft} />
  </Pressable>;
}
export const kindLabels: Record<Kind, string> = { folder: 'フォルダ', markdown: '文書', text: 'テキスト', table: '表', image: '画像', other: 'その他' };
export const kindIcons: Record<Kind, Glyph> = { folder: 'folder', markdown: 'file', text: 'file', table: 'table', image: 'image', other: 'file' };
export function entryHref(entry: Entry): Href {
  return entry.kind === 'folder' ? { pathname: '/repo/[repo]', params: { repo: entry.repo, folder: entry.id } } : { pathname: '/file/[id]', params: { id: entry.id } };
}
export function Notice({ title, detail, icon = 'info', warning, children }: { title: string; detail?: string; icon?: Glyph; warning?: boolean; children?: ReactNode }) {
  const c = useColors();
  return <View accessibilityLiveRegion="polite" style={{ backgroundColor: warning ? c.warning : c.tint, borderRadius: 13, padding: 15, gap: 9 }}>
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 9 }}><Icon name={icon} color={warning ? c.warn : c.accent} /><Copy tone={warning ? 'warn' : 'accent'} style={{ flex: 1, fontWeight: '800' }}>{title}</Copy></View>
    {detail && <Copy>{detail}</Copy>}
    {children && <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 4 }}>{children}</View>}
  </View>;
}
const states: Record<ContentStatus, [string, string]> = {
  loading: ['読み込み中', '準備ができると表示します。'], empty: ['表示できる項目はありません', '別の場所を開くか、条件を変えてください。'],
  failed: ['取得に失敗しました', '時間をおいて、もう一度お試しください。'], limit: ['上限を超えたため表示できません', '安全に表示できる取得サイズを超えています。'],
  unsupported: ['このファイル形式は表示できません', 'ファイルの種類はリポジトリから確認できます。'], invalid: ['ファイルの形式が正しくありません', '内容を安全に読み取れませんでした。'],
  missing: ['指定された項目は見つかりません', '削除されたか、移動した可能性があります。'], locked: ['閲覧をロックしました', '権限を確認できないため、資料は表示しません。'],
};
export function ContentNotice({ status, retry }: { status: ContentStatus; retry?: () => void }) {
  const [title, detail] = states[status];
  return <Notice title={title} detail={detail} warning={!['loading', 'empty'].includes(status)} icon={status === 'locked' ? 'lock' : 'info'}>
    {status === 'failed' && retry && <Action label="再試行" variant="pill" onPress={retry} />}
    {status === 'locked' && <Action label="接続設定" variant="pill" onPress={() => router.navigate('/connection')} />}
  </Notice>;
}
export function AccessNotice({ access, retry, settings = true }: { access: Exclude<Access, 'ready'>; retry: () => void; settings?: boolean }) {
  const content = access === 'disabled' ? ['このビルドでは GitHub 接続が無効です', '必要な保護機能が利用できないため、リポジトリや資料は表示しません。'] :
    access === 'failed' ? ['接続の確認に失敗しました', '資料は表示しません。接続を再確認してください。'] : access === 'checking' ? ['閲覧権限を確認しています', '確認が終わるまで資料は表示しません。'] : states.locked;
  return <Notice title={content[0]} detail={content[1]} warning={access !== 'checking'} icon="lock">
    {access !== 'checking' && access !== 'disabled' && <Action label="再確認" variant="pill" onPress={retry} />}
    {settings && <Action label="接続設定" variant="pill" onPress={() => router.navigate('/connection')} />}
  </Notice>;
}
export const styles = StyleSheet.create({
  text: { fontFamily: sans, fontSize: 15, lineHeight: 23 },
  header: { borderBottomWidth: StyleSheet.hairlineWidth },
  headerInner: { minHeight: 55, paddingHorizontal: 9, flexDirection: 'row', alignItems: 'center', width: '100%', maxWidth: 700, alignSelf: 'center' },
  page: { paddingHorizontal: 20, paddingTop: 18, paddingBottom: 40 },
  column: { width: '100%', maxWidth: 630, alignSelf: 'center', gap: 12 },
  section: { fontSize: 17, fontWeight: '800', lineHeight: 25 },
  kicker: { fontSize: 12, fontWeight: '800', lineHeight: 17, letterSpacing: 0.7 },
  row: { minHeight: 58, paddingVertical: 12, paddingHorizontal: 12, flexDirection: 'row', gap: 11, alignItems: 'center' },
  tile: { width: 40, height: 40, borderRadius: 10, alignItems: 'center', justifyContent: 'center' },
  action: { minHeight: 44, minWidth: 44, paddingVertical: 7, borderRadius: 10, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 7 },
});
