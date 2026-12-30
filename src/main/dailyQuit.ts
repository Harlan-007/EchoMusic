import { powerMonitor } from 'electron';
import log from './logger';
import {
  getNextDailyOccurrence,
  normalizeDailyQuitSettings,
  type DailyQuitSettings,
} from '../shared/dailyQuit';

/** 定时器晚到超过这个窗口（例如系统休眠）时不补退出，只排下一次。 */
const MAX_TIMER_LATE_MS = 60_000;

let quitTimer: ReturnType<typeof setTimeout> | null = null;
let quitCallback: (() => void) | null = null;
let scheduled: { settings: DailyQuitSettings; at: number } | null = null;
let resumeListenerAttached = false;

const clearQuitTimer = () => {
  if (quitTimer) {
    clearTimeout(quitTimer);
    quitTimer = null;
  }
};

const handleDailyQuitTimer = () => {
  quitTimer = null;
  const current = scheduled;
  scheduled = null;
  if (!current || !quitCallback) return;
  const now = Date.now();
  const lateBy = now - current.at;
  if (lateBy < -1_000 || lateBy > MAX_TIMER_LATE_MS) {
    log.info('[DailyQuit] Scheduled time missed or clock shifted; skipping this occurrence', {
      time: current.settings.time,
      lateByMs: lateBy,
    });
    scheduleDailyQuit(current.settings);
    return;
  }
  log.info('[DailyQuit] Daily quit time reached; quitting application', {
    time: current.settings.time,
  });
  quitCallback();
};

const handleSystemResume = () => {
  if (!scheduled) return;
  if (Date.now() < scheduled.at) return;
  log.info('[DailyQuit] Wake detected after scheduled time; skipping missed occurrence', {
    time: scheduled.settings.time,
  });
  scheduleDailyQuit(scheduled.settings);
};

/** 按设置重排下一次定时退出；关闭时只清理现有定时器。 */
export const scheduleDailyQuit = (value: unknown) => {
  clearQuitTimer();
  scheduled = null;
  const settings = normalizeDailyQuitSettings(value);
  if (!settings.enabled || !quitCallback) return;
  const now = new Date();
  const next = getNextDailyOccurrence(settings.time, now);
  const delayMs = Math.max(0, next.getTime() - now.getTime());
  scheduled = { settings, at: next.getTime() };
  quitTimer = setTimeout(handleDailyQuitTimer, delayMs);
  log.info('[DailyQuit] Scheduled daily quit', {
    time: settings.time,
    nextAt: next.toISOString(),
    delayMs,
  });
};

export const initializeDailyQuit = (value: unknown, quit: () => void) => {
  quitCallback = quit;
  if (!resumeListenerAttached) {
    powerMonitor.on('resume', handleSystemResume);
    resumeListenerAttached = true;
  }
  scheduleDailyQuit(value);
};

export const disposeDailyQuit = () => {
  clearQuitTimer();
  scheduled = null;
  quitCallback = null;
  if (resumeListenerAttached) {
    powerMonitor.removeListener('resume', handleSystemResume);
    resumeListenerAttached = false;
  }
};
