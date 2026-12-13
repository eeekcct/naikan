import type {PrivacyBridge} from './privacy-core';
export const androidPrivacy:boolean=false;
export function privacyBridge():PrivacyBridge {throw Error('Android privacy module unavailable');}
