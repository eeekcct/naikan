import { createContext, useContext, useRef, type ComponentRef } from 'react';
import { View, Text } from 'react-native';
import { Pill, useLabel, row } from './controls';
import { useColors } from './design';

export type ScrollListener = (top: number, height: number) => void;
export type ScrollBus = {
  jump(node: ComponentRef<typeof View> | null, offset: number): void;
  subscribe(fn: ScrollListener): () => void;
};
export const ScrollContext = createContext<ScrollBus | null>(null);
export function usePageStart() {
  const bus = useContext(ScrollContext),
    ref = useRef<ComponentRef<typeof View>>(null);
  return {
    ref,
    top: () => {
      if (ref.current) bus?.jump(ref.current, 0);
    },
  };
}
export function Pager({ page, pages, change }: { page: number; pages: number; change: (n: number) => void }) {
  const c = useColors(),
    l = useLabel();
  if (pages <= 1) return null;
  return (
    <View style={{ ...row, justifyContent: 'space-between' }}>
      {page > 0 ? (
        <Pill
          title={l('‹ Prev', '‹ 前へ')}
          label={l('Previous page', '前のページ')}
          press={() => change(page - 1)}
        />
      ) : (
        <View style={{ width: 60 }} />
      )}
      <Text style={{ color: c.muted, fontSize: 13, fontVariant: ['tabular-nums'] }}>
        {page + 1} / {pages}
      </Text>
      {page + 1 < pages ? (
        <Pill title={l('Next ›', '次へ ›')} label={l('Next page', '次のページ')} press={() => change(page + 1)} />
      ) : (
        <View style={{ width: 60 }} />
      )}
    </View>
  );
}
export function Note({ children }: { children: React.ReactNode }) {
  const c = useColors();
  return <Text style={{ fontSize: 13, lineHeight: 19, color: c.muted, flexShrink: 1 }}>{children}</Text>;
}
