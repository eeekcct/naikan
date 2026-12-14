import { fileLimit } from './map-regions';
const key = 'naikan.basemaps.v1';
export async function readMaps() {
  return localStorage.getItem(key) ?? '[]';
}
export async function writeMaps(text: string) {
  if (text === '[]') localStorage.removeItem(key);
  else localStorage.setItem(key, text);
}
export async function importMap() {
  const file = await new Promise<File | undefined>((resolve) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = '.geojson,.json,application/geo+json,application/json';
    input.onchange = () => resolve(input.files?.[0]);
    input.oncancel = () => resolve(undefined);
    input.click();
  });
  if (!file) return;
  if (!file.size || file.size > fileLimit) throw Error('File size');
  return file.text();
}
