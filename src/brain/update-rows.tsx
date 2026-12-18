import {View} from 'react-native';
import {useTabState} from './tab-memory';
import {useOpenObject} from './tab-history-context';
import {useLanguage} from './language';
import {localDay} from './instant';
import {QuietRow} from './design';
import {Pager,usePageStart} from './viewer-controls';
import {pageSlice} from './viewer-model';
import {names,subject} from './subject-labels';
import type {Obj} from './model';

// Updates use the local date of the edit, even for events with an earlier date.
export function UpdateRows({items,criteria,record}:{items:Obj[];criteria:string;record:()=>void}) {
  const {t,language}=useLanguage(),open=useOpenObject(),{ref,top}=usePageStart();
  const [saved,save]=useTabState('updates-page',{criteria,page:0});
  const {visible,page,pages}=pageSlice(items,saved.criteria===criteria?saved.page:0,50);
  const pager=<Pager page={page} pages={pages} change={next=>{save({criteria,page:next});top();}}/>;
  return <View ref={ref} collapsable={false}>
    {pager}
    {visible.map(item=>{
      const kind=subject(item),label=names(kind)?.[language==='ja'?1:0]??t(kind);
      const detail=[localDay(String(item.raw.updated_at??'')),label].filter(Boolean).join(' · ');
      return <QuietRow key={item.id} label={item.title} detail={detail}
        accessibilityLabel={item.title+' · '+detail} onPress={()=>{record();open(item.id);}}/>;
    })}
    {pager}
  </View>;
}
