import type { Language } from './locale-core';
import { clock } from './runs';

const fields = new Map<string, [string, string]>([
  ['distance', ['Distance', '距離']],
  ['distance_km', ['Distance', '距離']],
  ['distance_m', ['Distance', '距離']],
  ['duration_s', ['Duration', '時間']],
  ['pace', ['Pace', 'ペース']],
  ['pace_s_per_km', ['Pace', 'ペース']],
  ['avg_heart_rate', ['Average heart rate', '平均心拍数']],
  ['heart_rate', ['Heart rate', '心拍数']],
  ['pulse', ['Heart rate', '心拍数']],
  ['elevation', ['Elevation', '標高']],
  ['elevation_gain_m', ['Ascent', '獲得標高']],
]);

export function fieldName(field: string, language: Language) {
  return fields.get(field)?.[language === 'ja' ? 1 : 0] ?? field;
}

const operations = new Map<string, [string, string]>([
  ['sum', ['Total', '合計']],
  ['mean', ['Average', '平均']],
  ['min', ['Minimum', '最小']],
  ['max', ['Maximum', '最大']],
]);
export function metricTitle(field: string, operation: string, language: Language) {
  const name = fieldName(field, language);
  if (operation === 'count')
    return language === 'ja' ? name + 'の件数' : 'Count of ' + (fields.has(field) ? name.toLowerCase() : name);
  const pair = operations.get(operation);
  if (!pair) return name;
  if (!fields.has(field)) return language === 'ja' ? name + 'の' + pair[1] : pair[0] + ' · ' + field;
  if (operation === 'mean' && field === 'avg_heart_rate') return name;
  if (field === 'elevation_gain_m' && operation === 'sum')
    return language === 'ja' ? '累積上昇量' : 'Total ascent';
  return language === 'ja' ? pair[1] + name : pair[0] + ' ' + name.toLowerCase();
}

export function intervalTitle(interval: string, field: string, language: Language) {
  const name = fieldName(field, language);
  const label =
    interval === 'day'
      ? ['Daily', '日別']
      : interval === 'month'
        ? ['Monthly', '月別']
        : interval === 'year'
          ? ['Yearly', '年別']
          : undefined;
  if (!label) return name;
  return language === 'ja'
    ? label[1] + 'の' + name
    : label[0] + ' ' + (fields.has(field) ? name.toLowerCase() : name);
}

export function timeFormat(field: string, unit?: string | null) {
  // Preserve non-integral measurements and signed values in arbitrary datasets.
  if (field === 'duration_s' && (!unit || unit === 's'))
    return (v: number) => (Number.isSafeInteger(v) && v >= 0 ? clock(v) : v + ' s');
  if (unit === 's/km' && (field === 'pace' || field === 'pace_s_per_km'))
    return (v: number) => (Number.isSafeInteger(v) && v >= 0 ? clock(v) + ' /km' : v + ' s/km');
}
