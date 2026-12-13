import {requireOptionalNativeModule} from 'expo';
import {Platform} from 'react-native';
import type {PrivateCipher} from './private-cache';
type Native={create():Promise<string>;seal(id:string,data:Uint8Array,aad:Uint8Array):Promise<Uint8Array>;open(id:string,data:Uint8Array,aad:Uint8Array):Promise<Uint8Array>;destroy(id:string):Promise<void>};
// No app call sites: synthetic-device acceptance only. A memory key cannot restore across restart.
export async function createAndroidPrivateCipher(signal:AbortSignal):Promise<PrivateCipher>{
 if(signal.aborted||Platform.OS!=='android'||process.env.EXPO_PUBLIC_NAIKAN_PRIVATE_CACHE_TEST!=='1')throw Error('Private cipher preview unavailable');
 const module=requireOptionalNativeModule<Native>('NaikanCipher');if(!module)throw Error('Private cipher preview unavailable');
 const id=await module.create();
 if(signal.aborted){await module.destroy(id);throw Error('Private cache session closed');}
 let closed=false;
 const check=()=>{if(closed||signal.aborted)throw Error('Private cache session closed');};
 return {async seal(data,aad){check();const bytes=await module.seal(id,data,aad);check();return bytes;},async open(data,aad){check();const bytes=await module.open(id,data,aad);if(closed||signal.aborted){bytes.fill(0);throw Error('Private cache session closed');}return bytes;},async destroy(){closed=true;await module.destroy(id);}};
}
