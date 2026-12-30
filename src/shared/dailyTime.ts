/** 每日定时设置共用的 24 小时制 HH:mm 校验。 */
export const DAILY_TIME_PATTERN = /^([01]\d|2[0-3]):[0-5]\d$/;

export const isValidDailyTime = (value: unknown): value is string =>
  typeof value === 'string' && DAILY_TIME_PATTERN.test(value);
