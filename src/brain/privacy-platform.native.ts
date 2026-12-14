import {Platform} from 'react-native';
import {requireNativeModule} from 'expo';
import type {PrivacyActivityBridge} from './privacy-core';
export const androidPrivacy=Platform.OS==='android';
export function privacyBridge():PrivacyActivityBridge{return requireNativeModule<PrivacyActivityBridge>('NaikanPrivacy');}
