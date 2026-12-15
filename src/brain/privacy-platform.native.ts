import {Platform} from 'react-native';
import {requireNativeModule} from 'expo';
import type {PrivacyActivityBridge,OpeningEvents} from './privacy-core';
export const androidPrivacy=Platform.OS==='android';
export function privacyBridge():PrivacyActivityBridge & OpeningEvents{return requireNativeModule<PrivacyActivityBridge & OpeningEvents>('NaikanPrivacy');}
