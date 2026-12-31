import { type ComponentRef, useRef,createContext, useContext, useEffect, useLayoutEffect, useState, type ReactNode } from 'react';
import {
  View,
  Text,
  Pressable,
  KeyboardAvoidingView,
  Platform,
  BackHandler,
  ScrollView,
  TextInput,
} from 'react-native';
import { useColors, Glyph, type GlyphName } from './design';
import { useLanguage } from './language';
export function useLabel() {
  const { language } = useLanguage();
  return (en: string, ja: string) => (language === 'ja' ? ja : en);
}
export const wrap = { flexDirection: 'row', gap: 7, flexWrap: 'wrap', alignItems: 'center' } as const;
export const row = { flexDirection: 'row', alignItems: 'center', gap: 5 } as const;
// Keep private content in the same protected native window as the screen.
const Portal = createContext<((content: ReactNode) => void) | null>(null);
export function SheetHost({ children }: { children: ReactNode }) {
  const [body, set] = useState<ReactNode>(null);
  const parent=useContext(Portal);
  if(parent)return <>{children}</>;
  return (
    <Portal.Provider value={set}>
      <View style={{ flex: 1, minHeight: 0 }}>
        <View
          style={{ flex: 1, minHeight: 0 }}
          pointerEvents={body?'none':'auto'}
          accessibilityElementsHidden={!!body}
          importantForAccessibility={body ? 'no-hide-descendants' : 'auto'}
        >
          {children}
        </View>
        {body}
      </View>
    </Portal.Provider>
  );
}
export function Sheet({
  title,
  close,
  back=close,
  offset,
  scrollKey,
  children,
  footer,
  header,
}: {
  title: string;
  close: () => void;
  back?: () => void;
  offset?: {current:number};
  scrollKey?: string;
  children: ReactNode;
  footer?: ReactNode;
  header?: ReactNode;
}) {
  const scroll=useRef<ComponentRef<typeof ScrollView>>(null),restore=useRef(0);
  useLayoutEffect(()=>{restore.current=offset?.current??0;},[offset]);
  const portal = useContext(Portal),
    c = useColors(),
    l = useLabel();
  useEffect(() => {
    if (Platform.OS === 'web') {
      const key = (e: KeyboardEvent) => {
        if (e.key === 'Escape') back();
      };
      document.addEventListener('keydown', key);
      return () => document.removeEventListener('keydown', key);
    }
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      back();
      return true;
    });
    return () => sub.remove();
  }, [back]);
  useLayoutEffect(() => {
    portal?.(
      <KeyboardAvoidingView
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        style={{ position: 'absolute', inset: 0, backgroundColor: '#10161966', justifyContent: 'flex-end' }}
      >
        <Pressable accessible={false} onPress={close} style={{ position: 'absolute', inset: 0 }} />
        <View
          accessibilityViewIsModal
          style={{
            backgroundColor: c.bg,
            width: '100%',
            alignSelf: 'center',
            maxWidth: 640,
            maxHeight: '95%',
            gap: 10,
            borderTopLeftRadius: 20,
            borderTopRightRadius: 20,
            paddingHorizontal: 20,
            paddingVertical: 12,
          }}
        >
          <View style={{ ...row, justifyContent: 'space-between' }}>
            <Text accessibilityRole="header" style={{ color: c.fg, fontSize: 18, fontWeight: '600', flex: 1 }}>
              {title}
            </Text>
            <Icon name="close" label={l('Close', '閉じる')} press={close} />
          </View>
          {header}
          <ScrollView
            key={scrollKey}
            ref={scroll}
            onContentSizeChange={()=>{
              if(restore.current>0){scroll.current?.scrollTo({y:restore.current,animated:false});restore.current=0;}
            }}
            scrollEventThrottle={16}
            onScroll={offset?e=>{offset.current=e.nativeEvent.contentOffset.y;}:undefined}
            keyboardShouldPersistTaps="handled"
            style={{ flexShrink: 1 }}
            contentContainerStyle={{ gap: 12, paddingBottom: 8 }}
          >
            {children}
          </ScrollView>
          {footer}
        </View>
      </KeyboardAvoidingView>,
    );
    return () => portal?.(null);
  });
  return null;
}
type Button = { label?: string; active?: boolean; press: () => void };
export function Icon({ name, press, label, active }: Button & { name: GlyphName; label: string }) {
  const c = useColors();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ selected: active }}
      onPress={press}
      style={{
        width: 44,
        height: 44,
        justifyContent: 'center',
        alignItems: 'center',
        backgroundColor: active ? c.fill : 'transparent',
        borderRadius: 12,
      }}
    >
      <Glyph name={name} color={c.fg} size={20} />
    </Pressable>
  );
}
export function Pill({ title, label, press, active, wide }: Button & { title: string; wide?: boolean }) {
  const c = useColors();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label ?? title}
      accessibilityState={{ selected: active }}
      onPress={press}
      style={({ pressed }) => ({
        minHeight: wide ? 48 : 44,
        borderRadius: wide ? 11 : 18,
        paddingVertical: 8,
        paddingHorizontal: 13,
        maxWidth: '100%',
        opacity: pressed ? 0.7 : 1,
        alignItems: 'center',
        justifyContent: 'center',
        backgroundColor: active ? c.accent : c.fill,
      })}
    >
      <Text
        numberOfLines={2}
        style={{ fontWeight: '500', fontSize: wide ? 15 : 13, color: active ? c.onAccent : c.fg }}
      >
        {title}
      </Text>
    </Pressable>
  );
}
export function Input({
  label,
  value,
  change,
  focus,
  submit,
}: {
  label: string;
  value: string;
  change: (q: string) => void;
  focus?: () => void;
  submit?: () => void;
}) {
  const c = useColors(),
    { t } = useLanguage();
  return (
    <View style={{ ...row, minHeight: 46, borderRadius: 12, paddingLeft: 12, backgroundColor: c.fill }}>
      <Glyph name="search" color={c.muted} size={19} />
      <TextInput
        accessibilityLabel={label}
        placeholder={label}
        placeholderTextColor={c.muted}
        value={value}
        onChangeText={change}
        onFocus={focus}
        onSubmitEditing={submit}
        autoCorrect={false}
        autoCapitalize="none"
        returnKeyType="search"
        style={{ minWidth: 0, flex: 1, color: c.fg, fontSize: 15, paddingVertical: 10 }}
      />
      {value ? <Icon name="close" label={t('Clear search')} press={() => change('')} /> : null}
    </View>
  );
}
export function Skeleton() {
  const c = useColors(),
    { t } = useLanguage();
  return (
    <View
      accessible
      accessibilityLabel={t('Loading…')}
      accessibilityState={{ busy: true }}
      style={{ gap: 22, paddingVertical: 10 }}
    >
      {[0, 1, 2, 3].map((i) => (
        <View key={i} style={{ gap: 9 }}>
          <View style={{ backgroundColor: c.fill, borderRadius: 5, height: 16, width: i % 2 ? '63%' : '82%' }} />
          <View style={{ backgroundColor: c.fill, height: 11, width: '40%', borderRadius: 4 }} />
        </View>
      ))}
    </View>
  );
}
export function Empty({
  title,
  hint,
  icon,
  children,
}: {
  title: string;
  hint: string;
  icon: GlyphName;
  children?: ReactNode;
}) {
  const c = useColors();
  return (
    <View style={{ alignItems: 'center', padding: 18, gap: 14 }}>
      <Glyph name={icon} size={32} color={c.muted} />
      <Text style={{ color: c.fg, fontWeight: '600', fontSize: 17 }}>{title}</Text>
      <Text style={{ textAlign: 'center', lineHeight: 21, color: c.muted }}>{hint}</Text>
      {children}
    </View>
  );
}
