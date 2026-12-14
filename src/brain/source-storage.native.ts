import {File,Paths} from 'expo-file-system';
import * as SecureStore from 'expo-secure-store';

// Sample selection is Web-only. Native repository names are never registered.
export async function readSources(){return null;}
export async function writeSources(_value:string){}

// Upgrade path only. Do not open old copies, even on an authorized connection.
const keys=['naikan.sources.v1','naikan.offline.pointer.v1'];
const slots=()=>[0,1,2,3,4].map(i=>new File(Paths.document,'naikan-public-offline-'+i+'.json'));
export async function hasLegacyCopies(){
 if(slots().some(file=>file.exists))return true;
 for(const key of keys)if(await SecureStore.getItemAsync(key)!==null)return true;
 return false;
}
export async function deleteLegacyCopies(){
 for(const file of slots())if(file.exists)file.delete();
 for(const key of keys)await SecureStore.deleteItemAsync(key);
 if(await hasLegacyCopies())throw Error('Legacy cleanup incomplete');
}
