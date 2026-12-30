import { execFile } from 'node:child_process';
import { userInfo } from 'node:os';
import { app } from 'electron';
import log from './logger';
import { getMainAppSettings, setMainAppSetting } from './storage/settings';
import {
  DAILY_LAUNCH_REGISTER_SCRIPT,
  DAILY_LAUNCH_TASK_NAME,
  DAILY_LAUNCH_UNREGISTER_SCRIPT,
  encodePowerShellCommand,
  normalizeDailyLaunchSettings,
  type DailyLaunchSettings,
} from '../shared/dailyLaunch';
import { AUTO_START_ARG } from '../shared/system';

const POWERSHELL_TIMEOUT_MS = 30_000;

export interface SyncDailyLaunchOptions {
  dailyLaunch: unknown;
  /** 原「开机自启动」状态：开启时任务同时挂登录触发器，关闭时只保留每日触发器。 */
  autoLaunch: boolean;
}

export interface SyncDailyLaunchResult {
  ok: boolean;
  error?: string;
}

const resolveAccountName = (): string => {
  const username = process.env.USERNAME || userInfo().username;
  const domain = process.env.USERDOMAIN;
  return domain ? `${domain}\\${username}` : username;
};

const runPowerShell = (script: string, extraEnv: Record<string, string>): Promise<void> =>
  new Promise((resolve, reject) => {
    execFile(
      'powershell.exe',
      [
        '-NoProfile',
        '-NonInteractive',
        '-ExecutionPolicy',
        'Bypass',
        '-EncodedCommand',
        encodePowerShellCommand(script),
      ],
      {
        windowsHide: true,
        timeout: POWERSHELL_TIMEOUT_MS,
        env: { ...process.env, ...extraEnv },
      },
      (error, _stdout, stderr) => {
        if (error) {
          const detail = String(stderr || '').trim();
          reject(new Error(detail ? `${error.message}: ${detail}` : error.message));
          return;
        }
        resolve();
      },
    );
  });

// 设置变更、备份恢复与启动校准可能并发触发；串行执行，避免持久化状态和系统登录项交错。
let syncQueue: Promise<unknown> = Promise.resolve();

const enqueue = <T>(task: () => Promise<T>): Promise<T> => {
  const next = syncQueue.then(task, task);
  syncQueue = next.then(
    () => undefined,
    () => undefined,
  );
  return next;
};

interface NormalizedLaunchOptions {
  dailyLaunch: DailyLaunchSettings;
  autoLaunch: boolean;
}

const resolveLaunchOptions = (options: SyncDailyLaunchOptions): NormalizedLaunchOptions => {
  const settings = normalizeDailyLaunchSettings(options.dailyLaunch);
  return { dailyLaunch: settings, autoLaunch: Boolean(options.autoLaunch) };
};

/** 主进程唯一状态来源：每次都从持久化设置读取，不保留会被备份恢复绕过的缓存。 */
const readLaunchOptions = (): NormalizedLaunchOptions => {
  const settings = getMainAppSettings();
  return resolveLaunchOptions({
    dailyLaunch: settings.dailyLaunch,
    autoLaunch: settings.autoLaunch,
  });
};

const applyDailyLaunchTask = async (
  options: SyncDailyLaunchOptions,
): Promise<SyncDailyLaunchResult> => {
  const settings: DailyLaunchSettings = normalizeDailyLaunchSettings(options.dailyLaunch);
  // 与登录项注册一致：开发态未打包、非 Windows 平台都不碰系统计划任务，只保留设置持久化。
  if (process.platform !== 'win32' || !app.isPackaged) return { ok: true };
  try {
    if (!settings.enabled) {
      await runPowerShell(DAILY_LAUNCH_UNREGISTER_SCRIPT, {
        ECHOMUSIC_DAILY_TASK: DAILY_LAUNCH_TASK_NAME,
      });
      return { ok: true };
    }
    await runPowerShell(DAILY_LAUNCH_REGISTER_SCRIPT, {
      ECHOMUSIC_DAILY_TASK: DAILY_LAUNCH_TASK_NAME,
      ECHOMUSIC_DAILY_EXE: process.execPath,
      ECHOMUSIC_DAILY_ARGS: AUTO_START_ARG,
      ECHOMUSIC_DAILY_TIME: settings.time,
      ECHOMUSIC_DAILY_USER: resolveAccountName(),
      ECHOMUSIC_DAILY_LOGON: options.autoLaunch ? '1' : '0',
    });
    return { ok: true };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    log.error('[DailyLaunch] Failed to sync scheduled task', {
      enabled: settings.enabled,
      time: settings.time,
      message,
    });
    return { ok: false, error: message };
  }
};

/** 注册/取消登录项；Windows 给自启动项带 AUTO_START_ARG，插件据此认出自启。 */
const applyLoginItemSettings = (options: NormalizedLaunchOptions): void => {
  if (!app.isPackaged) return;
  if (process.platform === 'win32') {
    // 每日定时任务开启时由任务统一承载登录触发，Run 项让位，避免登录时被两处各拉起一次。
    app.setLoginItemSettings({
      openAtLogin: options.dailyLaunch.enabled ? false : options.autoLaunch,
      args: [AUTO_START_ARG],
    });
    return;
  }
  app.setLoginItemSettings({ openAtLogin: options.autoLaunch });
};

const applyLaunchOptions = async (
  options: NormalizedLaunchOptions,
): Promise<SyncDailyLaunchResult> => {
  const taskResult = await applyDailyLaunchTask(options);
  if (!taskResult.ok) return taskResult;
  try {
    applyLoginItemSettings(options);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    log.error('[DailyLaunch] Failed to apply login item settings', { message });
    return { ok: false, error: message };
  }
  return { ok: true };
};

/** 按持久化的设置校准计划任务与登录项（启动时、备份恢复后调用）。 */
export const syncStoredLaunchSettings = (): Promise<SyncDailyLaunchResult> =>
  enqueue(async () => applyLaunchOptions(readLaunchOptions()));

/** 原「开机自启动」开关：持久化后按当前每日定时设置同步系统登录项。 */
export const updateAutoLaunchSetting = (enabled: boolean): Promise<SyncDailyLaunchResult> =>
  enqueue(async () => {
    const previous = readLaunchOptions();
    const next: NormalizedLaunchOptions = { ...previous, autoLaunch: Boolean(enabled) };
    setMainAppSetting('autoLaunch', next.autoLaunch);
    return applyLaunchOptions(next);
  });

export interface UpdateDailyLaunchResult extends SyncDailyLaunchResult {
  settings: DailyLaunchSettings;
}

/**
 * 更新每日定时启动：任务或登录项同步失败时，把持久化设置恢复到上一个版本并
 * 重新应用旧设置，避免界面、数据库和系统状态彼此不一致。
 */
export const updateDailyLaunchSetting = (value: unknown): Promise<UpdateDailyLaunchResult> =>
  enqueue(async () => {
    const previous = readLaunchOptions();
    const next: NormalizedLaunchOptions = {
      ...previous,
      dailyLaunch: normalizeDailyLaunchSettings(value),
    };
    setMainAppSetting('dailyLaunch', next.dailyLaunch);
    const result = await applyLaunchOptions(next);
    if (result.ok) return { ok: true, settings: next.dailyLaunch };

    setMainAppSetting('dailyLaunch', previous.dailyLaunch);
    const rollback = await applyLaunchOptions(previous);
    if (!rollback.ok) {
      log.error('[DailyLaunch] Failed to restore previous launch settings', {
        message: rollback.error,
      });
    }
    return {
      ok: false,
      error: result.error || '同步每日定时启动任务失败',
      settings: previous.dailyLaunch,
    };
  });
