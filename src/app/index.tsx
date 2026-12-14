import {useCallback,useState} from 'react';
import {useFocusEffect} from 'expo-router';
import {View} from 'react-native';
import {Navigation} from '../brain/navigation';
import {useLibrary} from '../brain/session';
import {androidPrivacy} from '../brain/privacy-platform';
import {PrivacyGate} from '../brain/privacy-gate';
import type {PrivacyLease} from '../brain/privacy-core';

// A focused root without repository content marks safe native layout. The native module
// decides whether its lease and epoch may be cleared after traversal.
export default function Index(){
 const {privacy,library,busy,ready}=useLibrary();
 const [gate,setGate]=useState<{owner?:PrivacyLease;id:string}>();
 useFocusEffect(useCallback(()=>{
  if(!androidPrivacy||!ready||library?.source.sessionOnly||busy||(privacy&&!privacy.owner.aborted))return;
  let live=true;
  if(privacy)void privacy.id.then(id=>{if(live)setGate({owner:privacy,id});}).catch(()=>{});
  else setGate({id:''});
  return()=>{live=false;setGate(undefined);};
 },[privacy,library,busy,ready]));
 const safe=gate&&gate.owner===privacy&&ready&&!busy&&!library?.source.sessionOnly&&(!privacy||privacy.owner.aborted);
 return <View style={{flex:1}}><Navigation/>{safe?<PrivacyGate lease={gate.id}/>:null}</View>;
}
