import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  DEFAULT_DAILY_QUIT_SETTINGS,
  getMsUntilNextDailyOccurrence,
  getNextDailyOccurrence,
  normalizeDailyQuitSettings,
} from '../src/shared/dailyQuit.ts';

test('normalizeDailyQuitSettings defaults to disabled 22:00 and rejects corrupt values', () => {
  assert.deepEqual(normalizeDailyQuitSettings(undefined), DEFAULT_DAILY_QUIT_SETTINGS);
  assert.deepEqual(normalizeDailyQuitSettings('garbage'), DEFAULT_DAILY_QUIT_SETTINGS);
  assert.deepEqual(normalizeDailyQuitSettings({ enabled: 'true', time: '24:00' }), {
    enabled: false,
    time: '22:00',
  });
  assert.deepEqual(normalizeDailyQuitSettings({ enabled: true, time: '07:05' }), {
    enabled: true,
    time: '07:05',
  });
});

test('next daily occurrence stays today when the time is still ahead', () => {
  const now = new Date(2026, 11, 28, 21, 59, 59, 400);
  const next = getNextDailyOccurrence('22:00', now);
  assert.equal(next.getTime(), new Date(2026, 11, 28, 22, 0, 0, 0).getTime());
  assert.equal(getMsUntilNextDailyOccurrence('22:00', now), 600);
});

test('next daily occurrence moves to tomorrow when now equals or is past the time', () => {
  assert.equal(
    getNextDailyOccurrence('22:00', new Date(2026, 11, 28, 22, 0, 0, 0)).getTime(),
    new Date(2026, 11, 29, 22, 0, 0, 0).getTime(),
  );
  assert.equal(
    getNextDailyOccurrence('08:00', new Date(2026, 11, 28, 23, 59, 59, 999)).getTime(),
    new Date(2026, 11, 29, 8, 0, 0, 0).getTime(),
  );
});

test('next daily occurrence crosses month and year boundaries', () => {
  const next = getNextDailyOccurrence('00:30', new Date(2026, 11, 31, 23, 30, 0, 0));
  assert.equal(next.getTime(), new Date(2027, 0, 1, 0, 30, 0, 0).getTime());
});

test('invalid stored time falls back to the default 22:00 when scheduling', () => {
  const next = getNextDailyOccurrence('99:99', new Date(2026, 11, 28, 20, 0, 0, 0));
  assert.equal(next.getTime(), new Date(2026, 11, 28, 22, 0, 0, 0).getTime());
});
