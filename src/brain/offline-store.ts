import type {SnapshotStore} from './offline-snapshot';
export const offlineAvailable=false;
const unavailable=async():Promise<never>=>{throw Error('Offline storage is native-only');};
export const offlineStore:SnapshotStore&{clear():Promise<void>}={read:unavailable,replace:unavailable,remove:unavailable,clear:unavailable};
