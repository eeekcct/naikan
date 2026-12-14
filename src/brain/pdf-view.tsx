import { useEffect, useState } from 'react';
import { View } from 'react-native';
import { requireOptionalNativeModule } from 'expo';
import { loadPdf, pdfBase64 } from './pdf-preview';
import { useLanguage } from './language';
import { Skeleton, Pill, Empty, useLabel } from './controls';
import { Pager } from './viewer-controls';
import { PreviewCanvas } from './preview-canvas';
import type { Brain, Obj, Content } from './model';
type Rendered = { base64: string; width: number; height: number; count: number };
const native = requireOptionalNativeModule<{ renderPage(data: string, page: number): Promise<Rendered> }>(
  'NaikanPdf',
);
export const pdfPreviewEnabled = process.env.EXPO_PUBLIC_NAIKAN_PDF_PREVIEW === '1' && native !== null;
export function PdfPreview({ b, o, c }: { b: Brain; o: Obj; c: Content }) {
  const { t } = useLanguage(),
    l = useLabel(),
    [page, setPage] = useState(0),
    [data, setData] = useState<Rendered>(),
    [error, setError] = useState(false),
    [attempt, retry] = useState(0);
  useEffect(() => {
    if (!pdfPreviewEnabled || b.invalid || b.source.sessionOnly) return;
    let live = true;
    void loadPdf(b, o, c)
      .then((bytes) => {
        if (!live || !native || b.invalid) throw Error('PDF preview unavailable.');
        return native.renderPage(pdfBase64(bytes), page);
      })
      .then(
        (value) => {
          if (live && !b.invalid) setData(value);
        },
        () => {
          if (live) setError(true);
        },
      );
    return () => {
      live = false;
    };
  }, [b, o, c, page, attempt]);
  if (b.invalid || !pdfPreviewEnabled || b.source.sessionOnly) return null;
  if (error)
    return (
      <Empty
        icon="broken"
        title={t('PDF preview unavailable.')}
        hint={l('Could not display this page.', 'このページを表示できません。')}
      >
        <Pill
          title={l('Retry', '再試行')}
          press={() => {
            setError(false);
            setData(undefined);
            retry(attempt + 1);
          }}
        />
      </Empty>
    );
  return data ? (
    <View style={{ gap: 10 }}>
      <Pager
        page={page}
        pages={data.count}
        change={(p) => {
          setData(undefined);
          setPage(p);
        }}
      />
      <PreviewCanvas
        uri={'data:image/png;base64,' + data.base64}
        width={data.width}
        height={data.height}
        label={t('PDF page') + ' ' + (page + 1)}
        fail={() => setError(true)}
      />
    </View>
  ) : (
    <Skeleton />
  );
}
