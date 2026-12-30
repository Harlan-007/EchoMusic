import { isValidDailyTime } from './dailyTime.ts';

export const DEFAULT_DAILY_QUIT_TIME = '22:00';
export const isValidDailyQuitTime = isValidDailyTime;

export interface DailyQuitSettings {
  enabled: boolean;
  /** 本地时间 HH:mm */
  time: string;
}

export const DEFAULT_DAILY_QUIT_SETTINGS: DailyQuitSettings = {
  enabled: false,
  time: DEFAULT_DAILY_QUIT_TIME,
};

export const normalizeDailyQuitSettings = (value: unknown): DailyQuitSettings => {
  const raw =
    value && typeof value === 'object' && !Array.isArray(value)
      ? (value as Partial<DailyQuitSettings>)
      : {};
  return {
    enabled: raw.enabled === true,
    time: isValidDailyTime(raw.time) ? raw.time : DEFAULT_DAILY_QUIT_TIME,
  };
};

/** 下一次到达该本地时间的时刻；当前时刻已过（含正好等于）则排到明天。 */
export const getNextDailyOccurrence = (time: string, now: Date = new Date()): Date => {
  const normalizedTime = isValidDailyTime(time) ? time : DEFAULT_DAILY_QUIT_TIME;
  const [hours, minutes] = normalizedTime.split(':').map(Number);
  const next = new Date(now.getTime());
  next.setHours(hours, minutes, 0, 0);
  if (next.getTime() <= now.getTime()) {
    next.setDate(next.getDate() + 1);
  }
  return next;
};

/** 距下一次到达该本地时间的毫秒数。 */
export const getMsUntilNextDailyOccurrence = (time: string, now: Date = new Date()): number =>
  getNextDailyOccurrence(time, now).getTime() - now.getTime();
