import {useCallback} from 'react';
import {useFocusEffect} from 'expo-router';
import {AppState,View} from 'react-native';
import {Navigation} from '../brain/navigation';
import {useLibrary} from '../brain/session';

// Only a focused connection screen with no published library may remove a
// closed session's native cover. No network/abort callback can clear it.
export default function Index(){
 const {privacy,library,busy}=useLibrary();
 useFocusEffect(useCallback(()=>{
  if(!privacy||library||busy||!privacy.owner.aborted)return;
  let live=true,first=0,second=0;
  function cancel(){cancelAnimationFrame(first);cancelAnimationFrame(second);}
  function attempt(){
   cancel();if(!live||AppState.currentState!=='active')return;
   first=requestAnimationFrame(()=>{second=requestAnimationFrame(()=>{
    if(live&&AppState.currentState==='active'&&privacy?.owner.aborted)
     void privacy.id.then(id=>live?privacy.bridge.clear(id):false).catch(()=>{});
   });});
  }
  attempt();const sub=AppState.addEventListener('change',attempt);
  return()=>{live=false;cancel();sub.remove();};
 },[privacy,library,busy]));
 return <View style={{flex:1}}><Navigation/></View>;
}
