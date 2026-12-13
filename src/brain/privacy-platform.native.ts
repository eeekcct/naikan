import {Platform} from 'react-native';
import {requireNativeModule} from 'expo';
import type {PrivacyBridge} from './privacy-core';
export const androidPrivacy=Platform.OS==='android';
export function privacyBridge():PrivacyBridge{return requireNativeModule<PrivacyBridge>('NaikanPrivacy');}
