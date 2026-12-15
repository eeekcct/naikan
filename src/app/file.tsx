import { useLanguage } from '../brain/language';
import { useEffect, useState } from 'react';
import { useLocalSearchParams } from 'expo-router';
import { useLibrary } from '../brain/session';
import { safePath } from '../brain/model';
import { SectionTitle } from '../brain/design';
import { Skeleton, Empty, useLabel, Pill } from '../brain/controls';
import { Note } from '../brain/viewer-controls';
import { Document, StackPage } from '../brain/ui';
export default function FileScreen() {
  const { t } = useLanguage(),
    l = useLabel(),
    [attempt, retry] = useState(0);
  const { path } = useLocalSearchParams<{ path: string }>(),
    source = useLibrary().library?.source,
    [state, setState] = useState<{ path: string; key?: string; text?: string; error?: string }>({ path: '' });
  const selected = typeof path === 'string' && safePath(path) && source ? path : '';
  useEffect(() => {
    let live = true;
    if (source && selected && /\.(md|markdown|txt|csv|json|yaml|yml|log)$/i.test(selected)) {
      source.read(selected).then(
        (text) => {
          if (live) setState({ path: selected, key: source.key, text });
        },
        () => {
          if (live) setState({ path: selected, key: source.key, error: 'File unavailable or exceeds limits' });
        },
      );
    }
    return () => {
      live = false;
    };
  }, [source, selected, attempt]);
  const parts = selected.split('/'),
    name = parts.pop();
  return (
    <StackPage>
      {name ? <SectionTitle>{name}</SectionTitle> : null}
      {parts.length ? <Note>{parts.join('  ›  ')}</Note> : null}
      {!selected || !/\.(md|markdown|txt|csv|json|yaml|yml|log)$/i.test(selected) ? (
        <Empty
          icon="document"
          title={t('Unavailable file')}
          hint={t('Unsupported or unavailable file. No external content is executed.')}
        />
      ) : state.path !== selected || state.key !== source?.key ? (
        <Skeleton />
      ) : state.error ? (
        <Empty
          icon="broken"
          title={t(state.error)}
          hint={l('Check the file and its size.', 'ファイルと容量を確認してください。')}
        >
          <Pill
            title={l('Retry', '再試行')}
            press={() => {
              setState({ path: '' });
              retry(attempt + 1);
            }}
          />
        </Empty>
      ) : !state.text ? (
        <Note>{l('Empty file', '空のファイルです。')}</Note>
      ) : (
        <Document text={state.text} markdown={/\.(md|markdown)$/i.test(selected)} />
      )}
    </StackPage>
  );
}
