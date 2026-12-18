import {useState} from 'react';
import {Text, View} from 'react-native';
import {Pill, Sheet, useLabel, wrap} from './controls';
import {useColors} from './design';
import {names} from './subject-labels';
import type {matchDirectory} from './entity-directory';

type Result = ReturnType<typeof matchDirectory>;

export function EntityFilter({result, size, multiple, choose, reset}: {
  result: Result; size: number; multiple: boolean;
  choose: (kind: string) => void; reset?: () => void;
}) {
  const [open, show] = useState(false);
  const [limit, more] = useState(24);
  const l = useLabel(), c = useColors();
  const {matches, kind, counts, total} = result;
  const label = (key: string) => {
    const pair = names(key);
    return pair ? l(...pair) : key;
  };
  const select = (key: string) => {show(false); choose(key);};
  const title = l('Entity type', '種類で絞り込み');
  return <View style={{...wrap, marginTop: 6}}>
    {multiple ? <Pill title={kind ? label(kind)+' ▾' : l('Type ▾', '種類 ▾')} active={!!kind}
      label={kind ? title+' · '+label(kind) : title} press={() => {more(24); show(true);}}/> : null}
    <Text style={{color:c.muted, fontSize:13}}>{matches.length} / {size}</Text>
    {reset ? <Pill title={l('Reset filters','絞り込みを解除')} press={reset}/> : null}
    {open ? <Sheet title={title} close={() => show(false)}>
      <View style={wrap}>
        <Pill title={l('All','すべて')+' · '+total} active={!kind} press={() => select('')}/>
        {[...counts].sort((a,b) => b[1]-a[1]).slice(0,limit).map(([key,n]) =>
          <Pill key={key} title={label(key)+' · '+n} active={kind===key} press={() => select(key)}/>)}
      </View>
      {counts.size>limit ? <Pill title={l('Show more','もっと見る')} press={() => more(limit+24)}/> : null}
    </Sheet> : null}
  </View>;
}
