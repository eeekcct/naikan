import { useEffect, useMemo, useState } from 'react';
import { View, Text, Pressable } from 'react-native';
import { current, type Brain, type Obj, type Content } from './model';
import { PdfPreview, pdfPreviewEnabled } from './pdf-view';
import { useColors, Glyph, SectionTitle } from './design';
import { Input, Sheet, Skeleton, Pill, useLabel, row, wrap } from './controls';
import { Note, Pager, usePageStart } from './viewer-controls';
import { pageSlice } from './viewer-model';
import { useLanguage } from './language';
import { useOpenObject } from './tab-history-context';
import { normalize } from './catalog';
import { PreviewCanvas } from './preview-canvas';
import { loadImage, imageMediaType, canPreviewImage } from './media';
import type { GalleryEntry } from './gallery';

export function MediaPanel({ b, o, pdf = false }: { b: Brain; o: Obj; pdf?: boolean }) {
  const entries = useMemo(
    () =>
      o.content
        .filter((c) =>
          pdf
            ? c.media_type === 'application/pdf' && ['primary', 'attachment'].includes(c.role)
            : imageMediaType(c.media_type) && ['primary', 'attachment', 'cover'].includes(c.role),
        )
        .map((file) => ({ object: o, file })),
    [o, pdf],
  );
  if (!entries.length || b.invalid || !current(b, o)) return null;
  return <MediaList b={b} entries={entries} pdf={pdf} />;
}

export function MediaList({
  b,
  entries,
  pdf = false,
  gallery = false,
  limited = false,
}: {
  b: Brain;
  entries: GalleryEntry[];
  pdf?: boolean;
  gallery?: boolean;
  limited?: boolean;
}) {
  const { t } = useLanguage(),
    l = useLabel(),
    c = useColors(),
    { ref, top } = usePageStart(),
    open = useOpenObject();
  const [query, change] = useState(''),
    [index, set] = useState(0),
    [selected, pick] = useState<GalleryEntry>();
  const results = useMemo(() => {
    const word = normalize(query);
    return word ? entries.filter((e) => normalize(e.object.title + ' ' + e.file.path).includes(word)) : entries;
  }, [query, entries]);
  const part = pageSlice(results, index, 20),
    at = selected
      ? results.findIndex((e) => e.object.id === selected.object.id && e.file.path === selected.file.path)
      : -1,
    active = results[at];
  const allowed = pdf ? !b.source.sessionOnly && pdfPreviewEnabled && !!b.source.readBytes : canPreviewImage(b);
  const label = pdf ? t('PDF previews') : t('Image previews');
  const navigate = (i: number) => {
    pick(results[i]);
    set(Math.floor(i / 20));
  };
  return (
    <View ref={ref} collapsable={false} style={{ gap: 10 }}>
      <SectionTitle detail={String(results.length) + (limited ? '+' : '')}>{label}</SectionTitle>
      {limited ? <Note>{t('Gallery entry limit reached.')}</Note> : null}
      {gallery || entries.length > 6 ? (
        <Input
          label={l('Search filenames', 'ファイル名を検索')}
          value={query}
          change={(v) => {
            change(v);
            set(0);
          }}
        />
      ) : null}
      {!allowed ? (
        <Note>{pdf ? t('PDF preview unavailable.') : t('Image preview unavailable for this source.')}</Note>
      ) : pdf ? (
        <Note>{t('Experimental PDF preview · trusted test documents only.')}</Note>
      ) : null}
      {!results.length ? <Note>{l('No matching files', '該当するファイルがありません。')}</Note> : null}
      <View>
        {part.visible.map(({ object: o, file }, i) => {
          const path = file.path.split('/'),
            name = path.pop(),
            kind = pdf ? 'PDF' : file.media_type === 'image/jpeg' ? 'JPG' : 'PNG';
          const title = gallery ? o.title : name,
            detail = gallery ? file.path : path.join(' / ');
          const action = allowed ? () => navigate(part.page * 20 + i) : gallery ? () => open(o.id) : undefined;
          return (
            <Pressable
              key={JSON.stringify([o.id, file.path])}
              disabled={!action}
              accessibilityRole={action ? 'button' : 'text'}
              accessibilityLabel={
                allowed
                  ? t(pdf ? 'Open PDF: ' : 'Preview image: ') + file.path + (gallery ? ' · ' + o.title : '')
                  : gallery
                    ? o.title
                    : file.path
              }
              onPress={action}
              style={({ pressed }) => ({
                ...row,
                gap: 12,
                paddingVertical: 12,
                minHeight: 60,
                borderBottomWidth: 1,
                borderColor: c.line,
                backgroundColor: pressed ? c.fill : c.bg,
              })}
            >
              <View
                style={{
                  width: 48,
                  height: 48,
                  borderRadius: 10,
                  backgroundColor: c.fill,
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: 2,
                }}
              >
                <Glyph name={pdf ? 'document' : 'grid'} size={18} color={c.muted} />
                <Text style={{ fontSize: 10, letterSpacing: 1, fontWeight: '600', color: c.muted }}>{kind}</Text>
              </View>
              <View style={{ flex: 1, gap: 4 }}>
                <Text numberOfLines={2} style={{ fontSize: 15, fontWeight: '500', color: c.fg }}>
                  {title}
                </Text>
                {detail ? (
                  <Text numberOfLines={2} style={{ fontSize: 12, color: c.muted }}>
                    {detail}
                  </Text>
                ) : null}
              </View>
              {action ? <Glyph name="chevron" size={16} color={c.muted} /> : null}
            </Pressable>
          );
        })}
      </View>
      <Pager
        {...part}
        change={(p) => {
          set(p);
          top();
        }}
      />
      {active && allowed ? (
        <Sheet
          title={label}
          close={() => pick(undefined)}
          footer={
            results.length > 1 ? (
              <View style={{ ...wrap, justifyContent: 'space-between' }}>
                {at > 0 ? (
                  <Pill
                    title={l('‹ Previous', '‹ 前へ')}
                    label={l('Previous file', '前のファイル')}
                    press={() => navigate(at - 1)}
                  />
                ) : (
                  <View />
                )}
                <Note>
                  {at + 1} / {results.length}
                </Note>
                {at + 1 < results.length ? (
                  <Pill
                    title={l('Next ›', '次へ ›')}
                    label={l('Next file', '次のファイル')}
                    press={() => navigate(at + 1)}
                  />
                ) : (
                  <View />
                )}
              </View>
            ) : undefined
          }
        >
          <Text selectable style={{ color: c.fg, fontWeight: '500' }}>
            {active.file.path}
          </Text>
          {pdf ? (
            <PdfPreview key={at} b={b} o={active.object} c={active.file} />
          ) : (
            <PngImage key={at} b={b} o={active.object} c={active.file} />
          )}
          {gallery ? (
            <Pill
              title={active.object.title + ' ›'}
              label={l('Open item', '項目を開く')}
              press={() => {
                pick(undefined);
                open(active.object.id);
              }}
            />
          ) : null}
        </Sheet>
      ) : null}
    </View>
  );
}

export function PngImage({ b, o, c, expectedHash }: { b: Brain; o: Obj; c: Content; expectedHash?: string }) {
  const { t } = useLanguage();
  const [failed, setFailed] = useState(false);
  const [result, setValue] = useState<{
    source: Brain;
    object: Obj;
    file: Content;
    expectedHash?: string;
    value: Awaited<ReturnType<typeof loadImage>>;
  }>();
  const value = result?.source === b && result.object === o && result.file === c && result.expectedHash === expectedHash ? result.value : undefined;
  useEffect(() => {
    let live = true;
    const signal = b.source.mediaSession;
    const close = () => {
      live = false;
      setValue(undefined);
      setFailed(true);
    };
    signal?.addEventListener('abort', close, { once: true });
    if (canPreviewImage(b))
      void loadImage(b, o, c, expectedHash).then(
        (v) => {
          if (live && canPreviewImage(b)) setValue({ source: b, object: o, file: c, expectedHash, value: v });
        },
        () => {
          if (live) setFailed(true);
        },
      );
    else close();
    return () => {
      live = false;
      signal?.removeEventListener('abort', close);
    };
  }, [b, o, c, expectedHash]);
  if (!canPreviewImage(b) || failed) return <Note>{t('Image preview unavailable.')}</Note>;
  if (!value) return <Skeleton />;
  return (
    <PreviewCanvas
      uri={value.uri}
      width={value.width}
      height={value.height}
      label={c.path}
      fail={() => setFailed(true)}
    />
  );
}
