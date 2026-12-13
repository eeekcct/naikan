import {Platform,type ViewProps} from 'react-native';
import {requireOptionalNativeModule,requireNativeView} from 'expo';
import type {ComponentType} from 'react';
import type {PrivacyBridge} from './privacy-core';
type Props=ViewProps&{lease:string};
const Gate:ComponentType<Props>|undefined=Platform.OS==='android'&&requireOptionalNativeModule<PrivacyBridge>('NaikanPrivacy')?requireNativeView<Props>('NaikanPrivacy'):undefined;
export function PrivacyGate({lease}:{lease:string}){
 return Gate?<Gate lease={lease} pointerEvents="none" importantForAccessibility="no" style={{position:'absolute',top:0,left:0,width:1,height:1}}/>:null;
}
