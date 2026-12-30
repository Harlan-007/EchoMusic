import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  DAILY_LAUNCH_REGISTER_SCRIPT,
  DAILY_LAUNCH_UNREGISTER_SCRIPT,
  DEFAULT_DAILY_LAUNCH_SETTINGS,
  encodePowerShellCommand,
  formatLocalDateKey,
  isValidDailyLaunchTime,
  normalizeDailyLaunchSettings,
  shouldSkipDuplicateAutoStart,
} from '../src/shared/dailyLaunch.ts';
import { isAutostartActivationArgv } from '../src/shared/system.ts';

test('daily launch time accepts only 24h HH:mm', () => {
  for (const time of ['00:00', '07:30', '12:59', '23:59']) {
    assert.equal(isValidDailyLaunchTime(time), true, time);
  }
  for (const time of ['24:00', '7:30', '23:60', '12:5', '', 'ab:cd', '08:00:00', null, undefined]) {
    assert.equal(isValidDailyLaunchTime(time), false, String(time));
  }
});

test('normalizeDailyLaunchSettings falls back to defaults for corrupt input', () => {
  assert.deepEqual(normalizeDailyLaunchSettings(undefined), DEFAULT_DAILY_LAUNCH_SETTINGS);
  assert.deepEqual(normalizeDailyLaunchSettings('garbage'), DEFAULT_DAILY_LAUNCH_SETTINGS);
  assert.deepEqual(normalizeDailyLaunchSettings({ enabled: 'true', time: '25:00' }), {
    enabled: false,
    time: '08:00',
  });
  assert.deepEqual(normalizeDailyLaunchSettings({ enabled: true, time: '21:45' }), {
    enabled: true,
    time: '21:45',
  });
});

test('register script wires daily trigger, optional logon trigger and non-intrusive settings', () => {
  assert.match(DAILY_LAUNCH_REGISTER_SCRIPT, /New-ScheduledTaskTrigger -Daily -At \$at/);
  assert.match(
    DAILY_LAUNCH_REGISTER_SCRIPT,
    /if \(\$withLogon\) \{ \$triggers \+= New-ScheduledTaskTrigger -AtLogOn -User \$account \}/,
  );
  assert.match(DAILY_LAUNCH_REGISTER_SCRIPT, /-StartWhenAvailable/);
  assert.match(DAILY_LAUNCH_REGISTER_SCRIPT, /-MultipleInstances IgnoreNew/);
  assert.match(DAILY_LAUNCH_REGISTER_SCRIPT, /-ExecutionTimeLimit \(\[TimeSpan\]::Zero\)/);
  assert.match(DAILY_LAUNCH_REGISTER_SCRIPT, /Register-ScheduledTask .*-Force/);
  // 参数只从环境变量读，脚本内不出现任何拼接的路径/时间字面量。
  assert.doesNotMatch(DAILY_LAUNCH_REGISTER_SCRIPT, /EchoMusic\.exe|--autostart/);
});

test('unregister script is idempotent when the task is missing', () => {
  assert.match(
    DAILY_LAUNCH_UNREGISTER_SCRIPT,
    /Get-ScheduledTask -TaskName \$taskName -ErrorAction SilentlyContinue/,
  );
  assert.match(
    DAILY_LAUNCH_UNREGISTER_SCRIPT,
    /if \(\$null -ne \$existing\) \{ Unregister-ScheduledTask/,
  );
});

test('powershell command encoding round-trips as UTF-16LE base64', () => {
  const decoded = Buffer.from(
    encodePowerShellCommand(DAILY_LAUNCH_REGISTER_SCRIPT),
    'base64',
  ).toString('utf16le');
  assert.equal(decoded, DAILY_LAUNCH_REGISTER_SCRIPT);
});

test('autostart activation argv is detected for silent second-instance handling', () => {
  assert.equal(isAutostartActivationArgv(['EchoMusic.exe', '--autostart']), true);
  assert.equal(isAutostartActivationArgv(['EchoMusic.exe']), false);
  assert.equal(isAutostartActivationArgv(['EchoMusic.exe', 'echomusic://share/abc']), false);
});

test('formatLocalDateKey uses local calendar date with zero padding', () => {
  assert.equal(formatLocalDateKey(new Date(2026, 11, 28, 23, 59, 59)), '2026-12-28');
  assert.equal(formatLocalDateKey(new Date(2026, 0, 5, 0, 0, 0)), '2026-01-05');
});

test('daily dedup only applies when both auto launch and daily launch are enabled', () => {
  const base = {
    isAutoStart: true,
    autoLaunch: true,
    dailyLaunchEnabled: true,
    lastAutoStartDate: '2026-12-28',
    today: '2026-12-28',
  };
  assert.equal(shouldSkipDuplicateAutoStart(base), true);
  // 只开每日定时启动：即使今天已经由定时启动拉起过一次，也不该用该去重拦截独立定时入口。
  assert.equal(shouldSkipDuplicateAutoStart({ ...base, autoLaunch: false }), false);
  // 只开开机自启：保持原有行为，不做每日去重。
  assert.equal(shouldSkipDuplicateAutoStart({ ...base, dailyLaunchEnabled: false }), false);
  // 手动启动不参与去重。
  assert.equal(shouldSkipDuplicateAutoStart({ ...base, isAutoStart: false }), false);
  // 昨天成功过、今天还没成功过：允许今天第一次自动启动。
  assert.equal(shouldSkipDuplicateAutoStart({ ...base, lastAutoStartDate: '2026-12-27' }), false);
  // 从未记录过：允许启动。
  assert.equal(shouldSkipDuplicateAutoStart({ ...base, lastAutoStartDate: null }), false);
  assert.equal(shouldSkipDuplicateAutoStart({ ...base, today: '' }), false);
});
