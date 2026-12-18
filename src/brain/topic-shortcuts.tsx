import {useMemo, useState} from 'react';
import {View} from 'react-native';
import {Pill, Sheet, useLabel, wrap} from './controls';
import {QuietRow} from './design';
import type {Brain, Obj} from './model';
import {useOpenObject} from './tab-history-context';
import {topicLabels, topicLinks} from './topic-links';

export function TopicShortcuts({b, o}: {b: Brain; o: Obj}) {
  const l = useLabel(), open = useOpenObject();
  const groups = useMemo(() => topicLinks(b, o), [b, o]);
  const [selection, select] = useState<keyof typeof topicLabels>();
  const [expanded, expand] = useState(false);
  const [limit, setLimit] = useState(20);
  const selected = groups.find(g => g.key === selection);
  if (!groups.length || b.invalid) return null;
  const label = (key: keyof typeof topicLabels) => l(topicLabels[key][0], topicLabels[key][1]);
  return <View style={wrap}>
    {(expanded ? groups : groups.slice(0, 3)).map(({key, items}) => {
      if (key === 'lists' && items.length === 1)
        return <Pill key={key} title={items[0].item.title} press={() => open(items[0].item.id)}/>;
      return <Pill key={key} title={label(key)+' · '+items.length} active={selection === key}
        press={() => {setLimit(20); select(key);}}/>;
    })}
    {groups.length > 3 ? <Pill title={expanded ? l('Show less', '閉じる') : l('More', 'ほか')+' +'+(groups.length - 3)}
      press={() => expand(!expanded)}/> : null}
    {selected ? <Sheet title={label(selected.key)} close={() => select(undefined)}>
      {selected.items.slice(0, limit).map(({item, qualified}) =>
        <QuietRow key={item.id} label={item.title} accessibilityLabel={label(selected.key)+" · "+item.title}
          detail={qualified ? l('See connection details for evidence', '根拠や条件は「つながり」で確認') : undefined}
          onPress={() => {select(undefined); open(item.id);}}/>)}
      {limit < selected.items.length ? <Pill title={l('Show more', 'もっと見る')}
        press={() => setLimit(n => n + 20)}/> : null}
    </Sheet> : null}
  </View>;
}
