import { File, Paths } from 'expo-file-system';
import { fileLimit, storageLimit } from './map-regions';
const store = () => new File(Paths.document, 'naikan-basemaps-v1.json');
export async function readMaps() {
  const file = store();
  if (!file.exists) return '[]';
  if (file.size > storageLimit) throw Error('File size');
  return file.text();
}
export async function writeMaps(text: string) {
  const file = store();
  if (text === '[]') {
    if (file.exists) file.delete();
    return;
  }
  file.write(text);
}
export async function importMap() {
  const picked = await File.pickFileAsync({ mimeTypes: ['*/*'] });
  if (picked.canceled) return;
  const file = picked.result;
  if (!file.size || file.size > fileLimit) throw Error('File size');
  return file.text();
}
