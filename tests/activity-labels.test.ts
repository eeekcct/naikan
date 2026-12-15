import { test, expect } from 'bun:test';
import { fieldName, metricTitle, intervalTitle, timeFormat } from '../src/brain/activity-labels';

test('activity summaries name the operation and keep custom field names intact', () => {
  expect(metricTitle('distance_km', 'sum', 'ja')).toBe('合計距離');
  expect(metricTitle('distance', 'sum', 'en')).toBe('Total distance');
  expect(metricTitle('pace', 'mean', 'ja')).toBe('平均ペース');
  expect(metricTitle('avg_heart_rate', 'mean', 'en')).toBe('Average heart rate');
  expect(metricTitle('elevation_gain_m', 'sum', 'ja')).toBe('累積上昇量');
  expect(metricTitle('duration_s', 'sum', 'en')).toBe('Total duration');
  expect(fieldName('pulse', 'ja')).toBe('心拍数');
  expect(fieldName('Project_X', 'ja')).toBe('Project_X');
  expect(metricTitle('Project_X', 'max', 'ja')).toBe('Project_Xの最大');
  expect(intervalTitle('month', 'distance', 'ja')).toBe('月別の距離');
  expect(intervalTitle('day', 'duration_s', 'en')).toBe('Daily duration');
});

test('display duration and pace only in their matching units', () => {
  expect(timeFormat('duration_s', 's')?.(3661)).toBe('1:01:01');
  expect(timeFormat('duration_s', 's')?.(0)).toBe('00:00');
  expect(timeFormat('pace', 's/km')?.(328)).toBe('05:28 /km');
  expect(timeFormat('duration_s', 's')?.(-5)).toBe('-5 s');
  expect(timeFormat('duration_s', 's')?.(0.25)).toBe('0.25 s');
  expect(timeFormat('pace', 'min/km')).toBeUndefined();
  expect(timeFormat('duration_s', 'ms')).toBeUndefined();
  expect(timeFormat('duration_s', '1')).toBeUndefined();
  expect(timeFormat('time', 's')).toBeUndefined();
});
