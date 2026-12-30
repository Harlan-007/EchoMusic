/**
 * 每日定时启动（Windows 计划任务）的共享定义。
 *
 * 渲染层设置页、主进程存储与计划任务脚本构造都只用这里的纯函数，
 * 不依赖 Electron，便于 node --test 直接覆盖。
 */

import { isValidDailyTime } from './dailyTime.ts';

/** 当前用户下的计划任务名（与 HKCU Run 项并存时由任务接管登录触发）。 */
export const DAILY_LAUNCH_TASK_NAME = 'EchoMusic-DailyLaunch';
export const DEFAULT_DAILY_LAUNCH_TIME = '08:00';
/** 主进程 KV：最近一次通过自启参数（开机自启/每日定时）成功启动应用的本地日期。 */
export const AUTO_START_LAST_DATE_KEY = 'main:autoStartLastDate';

export interface DailyLaunchSettings {
  enabled: boolean;
  /** 24 小时制 HH:mm，例如 "07:30"。 */
  time: string;
}

export const DEFAULT_DAILY_LAUNCH_SETTINGS: DailyLaunchSettings = {
  enabled: false,
  time: DEFAULT_DAILY_LAUNCH_TIME,
};

export const isValidDailyLaunchTime = isValidDailyTime;

/** 把持久化/备份/渲染层传来的任意值归一化为可用的设置对象。 */
export const normalizeDailyLaunchSettings = (value: unknown): DailyLaunchSettings => {
  const source =
    value && typeof value === 'object' && !Array.isArray(value)
      ? (value as Record<string, unknown>)
      : {};
  return {
    enabled: source.enabled === true,
    time: isValidDailyLaunchTime(source.time) ? source.time : DEFAULT_DAILY_LAUNCH_TIME,
  };
};

/** 本地时区的 YYYY-MM-DD，用于“每天只自动启动一次”的跨天判断。 */
export const formatLocalDateKey = (date: Date = new Date()): string => {
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${date.getFullYear()}-${month}-${day}`;
};

export interface AutoStartGateOptions {
  /** 本次进程是否由自启参数（--autostart）拉起。 */
  isAutoStart: boolean;
  autoLaunch: boolean;
  dailyLaunchEnabled: boolean;
  /** 上一次自启成功创建的本地日期；从未记录时为 null/undefined。 */
  lastAutoStartDate: string | null | undefined;
  today: string;
}

/**
 * “开机自启 + 每日定时启动”同时开启时，每天最多真正自动启动一次：
 * 登录自启/错过补跑谁先成功启动，谁就占掉当天名额，另一个入口当天不再重复拉起。
 * 只开定时启动（autoLaunch=false）时不做该去重，保证定时启动可独立每天生效；
 * 只开开机自启时保持原有登录自启行为不变。
 */
export const shouldSkipDuplicateAutoStart = (options: AutoStartGateOptions): boolean =>
  options.isAutoStart &&
  options.autoLaunch &&
  options.dailyLaunchEnabled &&
  Boolean(options.today) &&
  options.lastAutoStartDate === options.today;

/** Windows PowerShell 的 -EncodedCommand 需要 UTF-16LE 的 Base64。 */
export const encodePowerShellCommand = (script: string): string =>
  Buffer.from(script, 'utf16le').toString('base64');

/**
 * 注册/重建每日定时任务脚本。
 * 参数全部经环境变量传入，脚本本身为固定 ASCII 文本，不拼接用户输入。
 *
 * 触发器：每日 HH:mm；登录触发按 ECHOMUSIC_DAILY_LOGON=1 追加（原「开机自启动」仍生效）。
 * 设置：StartWhenAvailable（错过计划时间后尽快补跑）、MultipleInstances IgnoreNew
 * （与单实例锁配合，不会重复开窗/双开）、不限执行时长（不能把常驻应用在默认 3 天后杀掉）。
 */
export const DAILY_LAUNCH_REGISTER_SCRIPT = [
  "$ErrorActionPreference = 'Stop'",
  "$ProgressPreference = 'SilentlyContinue'",
  '$taskName = $env:ECHOMUSIC_DAILY_TASK',
  '$exePath = $env:ECHOMUSIC_DAILY_EXE',
  '$taskArgs = $env:ECHOMUSIC_DAILY_ARGS',
  '$time = $env:ECHOMUSIC_DAILY_TIME',
  '$account = $env:ECHOMUSIC_DAILY_USER',
  '$withLogon = $env:ECHOMUSIC_DAILY_LOGON -eq "1"',
  '$at = [datetime]::ParseExact($time, "HH:mm", [System.Globalization.CultureInfo]::InvariantCulture)',
  '$action = New-ScheduledTaskAction -Execute $exePath -Argument $taskArgs -WorkingDirectory (Split-Path -Parent $exePath)',
  '$triggers = @(New-ScheduledTaskTrigger -Daily -At $at)',
  'if ($withLogon) { $triggers += New-ScheduledTaskTrigger -AtLogOn -User $account }',
  '$settings = New-ScheduledTaskSettingsSet -StartWhenAvailable -MultipleInstances IgnoreNew -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -DontStopOnIdleEnd -ExecutionTimeLimit ([TimeSpan]::Zero)',
  'Register-ScheduledTask -TaskName $taskName -Action $action -Trigger $triggers -Settings $settings -User $account -RunLevel Limited -Force | Out-Null',
  // 显式 0：Register 的管道输出已 Out-Null，避免 -EncodedCommand 以最后一条命令的 $? 决定退出码。
  'exit 0',
].join('\r\n');

/** 注销任务脚本；任务不存在时安静通过，便于关闭开关与启动校准幂等执行。 */
export const DAILY_LAUNCH_UNREGISTER_SCRIPT = [
  "$ErrorActionPreference = 'Stop'",
  "$ProgressPreference = 'SilentlyContinue'",
  '$taskName = $env:ECHOMUSIC_DAILY_TASK',
  '$existing = Get-ScheduledTask -TaskName $taskName -ErrorAction SilentlyContinue',
  'if ($null -ne $existing) { Unregister-ScheduledTask -TaskName $taskName -Confirm:$false }',
  // 任务本就不存在也是成功：不写 exit 0 时 -EncodedCommand 会按上一条查询的 $? 返回 1。
  'exit 0',
].join('\r\n');
