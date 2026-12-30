import {
  AUTO_START_LAST_DATE_KEY,
  formatLocalDateKey,
  shouldSkipDuplicateAutoStart,
} from '../shared/dailyLaunch';
import { isAutostartActivationArgv } from '../shared/system';
import log from './logger';
import { getKvStorage } from './storage/kv';
import { getMainAppSettings } from './storage/settings';

const readLastAutoStartDate = (): string | null => {
  try {
    const value = getKvStorage().get<unknown>(AUTO_START_LAST_DATE_KEY);
    return typeof value === 'string' ? value : null;
  } catch (error) {
    log.error('[DailyLaunch] Failed to read last auto start date', error);
    return null;
  }
};

/**
 * 主进程在创建窗口前调用：两个自启入口同时开启时，当天已经成功自动启动过就静默退出，
 * 避免每日定时到点后再次拉起并常驻托盘。只开定时启动/只开开机自启时始终返回 false。
 */
export const shouldSkipCurrentAutoStart = (argv: string[], now: Date = new Date()): boolean => {
  if (!isAutostartActivationArgv(argv)) return false;
  try {
    const settings = getMainAppSettings();
    return shouldSkipDuplicateAutoStart({
      isAutoStart: true,
      autoLaunch: settings.autoLaunch,
      dailyLaunchEnabled: settings.dailyLaunch.enabled,
      lastAutoStartDate: readLastAutoStartDate(),
      today: formatLocalDateKey(now),
    });
  } catch (error) {
    log.error('[DailyLaunch] Failed to evaluate auto start gate', error);
    return false;
  }
};

/** 自动启动的主窗口创建成功后记录当天日期；手动启动不写入。 */
export const recordAutoStartToday = (argv: string[], now: Date = new Date()): void => {
  if (!isAutostartActivationArgv(argv)) return;
  try {
    getKvStorage().set(AUTO_START_LAST_DATE_KEY, formatLocalDateKey(now));
  } catch (error) {
    log.error('[DailyLaunch] Failed to record auto start date', error);
  }
};
