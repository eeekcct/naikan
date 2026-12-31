import { useEffect, useMemo, useState } from 'react';
import { Text, View } from 'react-native';
import type { Resource } from './blueprint';
import { canReadDocument, readDocument, type DocumentPreview } from './blueprint-document';
import { normalize } from './catalog';
import { Input, useLabel } from './controls';
import { DataGrid } from './data-grid';
import { useColors } from './design';
import type { Brain, Obj } from './model';
import { Note, Pager, usePageStart } from './viewer-controls';

export function BlueprintDocument({ b, o, resource }: { b: Brain; o: Obj; resource: Resource }) {
  const l = useLabel(),
    c = useColors(),
    { ref, top } = usePageStart();
  const [data, set] = useState<DocumentPreview | null>(),
    [page, move] = useState(0),
    [query, filter] = useState('');
  useEffect(() => {
    let live = true;
    const session = b.source.mediaSession;
    const clear = () => {
      if (live) set(null);
    };
    session?.addEventListener('abort', clear);
    readDocument(b, o, resource).then((rows) => {
      if (live) set(rows);
    }, clear);
    return () => {
      live = false;
      session?.removeEventListener('abort', clear);
    };
  }, [b, o, resource]);
  const results = useMemo(() => {
    if (data?.kind !== 'table') return [];
    const term = normalize(query);
    return term
      ? data.rows.filter((row) => row.some((value) => normalize(value).includes(term)))
      : data.rows;
  }, [data, query]);
  if (data === null || !canReadDocument(b))
    return (
      <Note>
        {l('Cannot verify or display this file.', 'このファイルを照合または表示できません。')}{' '}
        {resource.path}
      </Note>
    );
  if (!data) return <Note>{l('Checking file…', 'ファイルを照合中…')}</Note>;
  return (
    <View ref={ref} collapsable={false} style={{ gap: 10 }}>
      <Note>
        {l('File hash matched', 'ファイル照合済み')} · {resource.path}
      </Note>
      {data.kind === 'table' ? (
        <>
          <Input label={l('Filter rows', '行を絞り込む')} value={query} change={filter} />
          <DataGrid
            key={query}
            rows={results}
            columns={data.header.map((name) => ({ type: 'string', name }))}
            pageSize={Math.min(30, Math.max(3, Math.floor(300 / data.header.length)))}
          />
        </>
      ) : (
        <>
          <Note>{l('Source text', 'テキスト表示')}</Note>
          <Text selectable style={{ color: c.fg, lineHeight: 21 }}>
            {data.pages[page]}
          </Text>
          <Pager
            page={page}
            pages={data.pages.length}
            change={(next) => {
              top();
              move(next);
            }}
          />
        </>
      )}
    </View>
  );
}
