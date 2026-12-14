import type {PrivacyActivityBridge} from './privacy-core';
export const androidPrivacy:boolean=false;
export function privacyBridge():PrivacyActivityBridge {throw Error('Android privacy module unavailable');}
