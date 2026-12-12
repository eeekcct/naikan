// Native-only candidate. No real authorization UI until transport acceptance.
import {fetch} from 'expo/fetch';
import {startDeviceFlow,pollDeviceFlow,refreshDeviceCredentials,type DeviceCode,type Credentials} from './device-flow-core';
export const beginAuthorization=(clientId:string,signal:AbortSignal)=>startDeviceFlow(fetch,clientId,signal);
export const finishAuthorization=(clientId:string,code:DeviceCode,signal:AbortSignal)=>pollDeviceFlow(fetch,clientId,code,signal);
export const renewAuthorization=(clientId:string,previous:Credentials,signal:AbortSignal)=>refreshDeviceCredentials(fetch,clientId,previous,signal);
