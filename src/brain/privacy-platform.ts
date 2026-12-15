import type {PrivacyActivityBridge,OpeningEvents} from './privacy-core';
export const androidPrivacy:boolean=false;
export function privacyBridge():PrivacyActivityBridge & OpeningEvents {throw Error('Android privacy module unavailable');}
