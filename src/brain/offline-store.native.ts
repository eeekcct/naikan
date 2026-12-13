import {File,Paths} from 'expo-file-system';
import * as SecureStore from 'expo-secure-store';
import {slotStore,MAX_RECORD_BYTES,type Slot} from './offline-slot-store';
const key='naikan.offline.pointer.v1';
const file=(slot:Slot)=>new File(Paths.document,'naikan-public-offline-'+slot+'.json');
export const offlineAvailable=true;
export const offlineStore=slotStore({
 readPointer:()=>SecureStore.getItemAsync(key),
 writePointer:value=>SecureStore.setItemAsync(key,value),
 clearPointer:()=>SecureStore.deleteItemAsync(key),
 async sizeSlot(slot){const f=file(slot);return f.exists?f.size:null;},
 async readSlot(slot){const f=file(slot);if(!f.exists)return null;if(f.size>MAX_RECORD_BYTES)throw Error('Offline record size limit');return f.text();},
 async writeSlot(slot,value){const f=file(slot);if(f.exists)f.delete();f.create();await f.write(value);},
 async deleteSlot(slot){const f=file(slot);if(f.exists)f.delete();}
});
