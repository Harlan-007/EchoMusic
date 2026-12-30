<script setup lang="ts">
import { computed, nextTick, ref, watch } from 'vue';
import { Icon } from '@iconify/vue';
import { iconChevronDown, iconClock } from '@/icons';
import Popover from '@/components/ui/Popover.vue';

type TimeUnit = 'hour' | 'minute';

const HOURS = Array.from({ length: 24 }, (_, index) => String(index).padStart(2, '0'));
const MINUTES = Array.from({ length: 60 }, (_, index) => String(index).padStart(2, '0'));
const WHEEL_STEP_PIXELS = 32;
const WHEEL_NOTCH_MIN_PIXELS = 48;
const VISIBLE_ROWS = 3;

const props = withDefaults(
  defineProps<{
    modelValue: string;
    disabled?: boolean;
    pickerLabel: string;
  }>(),
  { disabled: false },
);

const emit = defineEmits<{
  (event: 'change', value: string): void;
}>();

const panelOpen = ref(false);
const draftHour = ref('00');
const draftMinute = ref('00');
const hourListRef = ref<HTMLElement | null>(null);
const wheelRemainders = { hour: 0, minute: 0 };

const draftValue = computed(() => `${draftHour.value}:${draftMinute.value}`);

const parseTime = (value: string) => {
  const match = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(value);
  if (!match) return { hour: '00', minute: '00' };
  return { hour: match[1], minute: match[2] };
};

const getValues = (unit: TimeUnit) => (unit === 'hour' ? HOURS : MINUTES);
const getDraftValue = (unit: TimeUnit) => (unit === 'hour' ? draftHour.value : draftMinute.value);

const buildVisibleWindow = (values: string[], current: string) => {
  const count = values.length;
  const index = Math.max(0, values.indexOf(current));
  return Array.from({ length: VISIBLE_ROWS }, (_, offset) => {
    const shift = offset - Math.floor(VISIBLE_ROWS / 2);
    return values[(index + shift + count) % count];
  });
};

const hourWindow = computed(() => buildVisibleWindow(HOURS, draftHour.value));
const minuteWindow = computed(() => buildVisibleWindow(MINUTES, draftMinute.value));

const focusHourColumn = async () => {
  await nextTick();
  hourListRef.value?.focus({ preventScroll: true });
};

watch(panelOpen, (open) => {
  if (!open) return;
  const parsed = parseTime(props.modelValue);
  draftHour.value = parsed.hour;
  draftMinute.value = parsed.minute;
  wheelRemainders.hour = 0;
  wheelRemainders.minute = 0;
  void focusHourColumn();
});

watch(
  () => props.disabled,
  (disabled) => {
    if (disabled) panelOpen.value = false;
  },
);

const handleOpenChange = (open: boolean) => {
  if (open && props.disabled) return;
  panelOpen.value = open;
};

const selectPart = (unit: TimeUnit, value: string) => {
  if (unit === 'hour') draftHour.value = value;
  else draftMinute.value = value;
};

const stepValue = (unit: TimeUnit, steps: number) => {
  const values = getValues(unit);
  const count = values.length;
  const current = Math.max(0, values.indexOf(getDraftValue(unit)));
  const next = (((current + steps) % count) + count) % count;
  selectPart(unit, values[next]);
};

const handleColumnWheel = (unit: TimeUnit, event: WheelEvent) => {
  event.preventDefault();
  const normalizedDelta =
    event.deltaMode === 1
      ? event.deltaY * WHEEL_STEP_PIXELS
      : event.deltaMode === 2
        ? event.deltaY * 94
        : event.deltaY;
  if (!normalizedDelta) return;
  const direction = Math.sign(normalizedDelta);

  // 一个鼠标滚轮档位只切换一格，不按像素距离换算成多格。
  if (Math.abs(normalizedDelta) >= WHEEL_NOTCH_MIN_PIXELS) {
    wheelRemainders[unit] = 0;
    stepValue(unit, direction);
    return;
  }

  // 触控板等设备会连续发送小幅位移，累加到一步再切换。
  if (direction !== Math.sign(wheelRemainders[unit])) {
    wheelRemainders[unit] = 0;
  }
  wheelRemainders[unit] += normalizedDelta;
  const steps = Math.trunc(wheelRemainders[unit] / WHEEL_STEP_PIXELS);
  if (steps === 0) return;
  wheelRemainders[unit] -= steps * WHEEL_STEP_PIXELS;
  stepValue(unit, steps);
};

const handleColumnKeydown = (unit: TimeUnit, event: KeyboardEvent) => {
  const values = getValues(unit);
  let steps = 0;
  if (event.key === 'ArrowDown') steps = 1;
  else if (event.key === 'ArrowUp') steps = -1;
  else if (event.key === 'PageDown') steps = VISIBLE_ROWS;
  else if (event.key === 'PageUp') steps = -VISIBLE_ROWS;
  else if (event.key === 'Home') {
    event.preventDefault();
    selectPart(unit, values[0]);
    return;
  } else if (event.key === 'End') {
    event.preventDefault();
    selectPart(unit, values[values.length - 1]);
    return;
  } else return;
  event.preventDefault();
  stepValue(unit, steps);
};

const closeAndEmit = (value: string) => {
  panelOpen.value = false;
  if (value !== props.modelValue) emit('change', value);
};

const confirmDraft = () => closeAndEmit(draftValue.value);

const useCurrentTime = () => {
  const now = new Date();
  const value = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
  closeAndEmit(value);
};
</script>

<template>
  <Popover
    trigger="click"
    :open="panelOpen"
    :disabled="disabled"
    :show-arrow="false"
    side="bottom"
    align="center"
    :side-offset="4"
    content-class="settings-time-content"
    @update:open="handleOpenChange"
  >
    <template #trigger>
      <button
        type="button"
        class="settings-time-trigger echo-field-sized motion-control-feedback"
        :class="{ 'is-open': panelOpen }"
        :disabled="disabled"
        :aria-label="`${pickerLabel}，当前 ${modelValue}`"
        aria-haspopup="dialog"
        :aria-expanded="panelOpen"
      >
        <Icon :icon="iconClock" width="15" height="15" class="settings-time-icon" />
        <span class="settings-time-value">{{ modelValue }}</span>
        <Icon
          :icon="iconChevronDown"
          width="14"
          height="14"
          class="settings-time-arrow"
          :class="{ 'is-open': panelOpen }"
        />
      </button>
    </template>

    <div class="settings-time-panel" role="dialog" :aria-label="`${pickerLabel}选择`">
      <div class="settings-time-columns">
        <div class="settings-time-column">
          <div
            ref="hourListRef"
            class="settings-time-list"
            role="listbox"
            tabindex="0"
            :aria-label="`${pickerLabel}小时`"
            @wheel.prevent="handleColumnWheel('hour', $event)"
            @keydown="handleColumnKeydown('hour', $event)"
          >
            <button
              v-for="(hour, index) in hourWindow"
              :key="hour"
              type="button"
              role="option"
              class="settings-time-option"
              :data-value="hour"
              :data-selected="index === 1"
              :aria-selected="index === 1"
              tabindex="-1"
              @click="selectPart('hour', hour)"
            >
              {{ hour }}
            </button>
          </div>
        </div>

        <div class="settings-time-column">
          <div
            class="settings-time-list"
            role="listbox"
            tabindex="0"
            :aria-label="`${pickerLabel}分钟`"
            @wheel.prevent="handleColumnWheel('minute', $event)"
            @keydown="handleColumnKeydown('minute', $event)"
          >
            <button
              v-for="(minute, index) in minuteWindow"
              :key="minute"
              type="button"
              role="option"
              class="settings-time-option"
              :data-value="minute"
              :data-selected="index === 1"
              :aria-selected="index === 1"
              tabindex="-1"
              @click="selectPart('minute', minute)"
            >
              {{ minute }}
            </button>
          </div>
        </div>
      </div>

      <div class="settings-time-footer">
        <button type="button" class="settings-time-quick" @click="useCurrentTime">此刻</button>
        <button type="button" class="settings-time-confirm" @click="confirmDraft">确定</button>
      </div>
    </div>
  </Popover>
</template>

<style scoped>
@reference "@/style.css";

.settings-time-trigger {
  @apply inline-flex rounded-control text-text-main items-center gap-2 cursor-pointer overflow-hidden;
  width: 108px;
  padding: 0 var(--field-padding-x);
  background: var(--field-bg);
  border: 0;
  box-shadow: var(--control-neutral-action-shadow);
  font-variant-numeric: tabular-nums;
  transition:
    background-color var(--motion-duration-fast) var(--motion-ease-standard),
    color var(--motion-duration-fast) var(--motion-ease-standard),
    box-shadow var(--motion-duration-fast) var(--motion-ease-standard);
}

.settings-time-trigger:hover:not(:disabled):not(.is-open) {
  background: var(--control-hover-bg);
}

.settings-time-trigger:focus-visible:not(:disabled):not(.is-open) {
  background: var(--control-hover-bg);
}

.settings-time-trigger.is-open {
  background: var(--control-active-bg);
  color: var(--color-primary-text);
  box-shadow: var(--control-active-shadow);
}

.settings-time-trigger:disabled {
  opacity: 0.5;
  cursor: not-allowed;
}

.settings-time-icon {
  flex-shrink: 0;
  color: var(--color-text-secondary);
}

.settings-time-value {
  flex: 1;
  min-width: 0;
  text-align: left;
  color: inherit;
  letter-spacing: 0.01em;
}

.settings-time-arrow {
  flex-shrink: 0;
  color: var(--color-text-secondary);
  transition: transform var(--motion-duration-fast) var(--motion-ease-standard);
}

.settings-time-arrow.is-open {
  transform: rotate(180deg);
}

@media (prefers-reduced-motion: reduce) {
  .settings-time-trigger,
  .settings-time-arrow {
    transition: none;
  }
}
</style>

<style>
.echo-popover-content.settings-time-content {
  width: auto;
  max-width: min(200px, calc(100vw - 24px));
  padding: 6px;
  border: 1px solid var(--surface-outline);
  border-radius: var(--radius-popover);
}

.settings-time-panel {
  display: flex;
  flex-direction: column;
  gap: 2px;
}

.settings-time-columns {
  display: flex;
  align-items: flex-start;
  justify-content: center;
  gap: 2px;
}

.settings-time-column {
  display: flex;
  flex-direction: column;
  align-items: stretch;
  gap: 2px;
  width: 50px;
}

.settings-time-list {
  position: relative;
  display: flex;
  flex-direction: column;
  gap: 2px;
  box-sizing: border-box;
  height: 94px;
  padding: 0;
  overflow: hidden;
  border-radius: var(--radius-control);
  outline: none;
  scrollbar-width: none;
  -ms-overflow-style: none;
}

.settings-time-list::-webkit-scrollbar {
  display: none;
}

.settings-time-option {
  box-sizing: border-box;
  flex-shrink: 0;
  width: 100%;
  height: 30px;
  padding: 0;
  border: 0;
  border-radius: var(--radius-control);
  background: transparent;
  color: var(--color-text-main);
  font-size: var(--field-font-size);
  font-weight: 600;
  line-height: 20px;
  font-variant-numeric: tabular-nums;
  cursor: pointer;
  transition:
    background-color var(--motion-duration-fast) var(--motion-ease-standard),
    color var(--motion-duration-fast) var(--motion-ease-standard);
}

.settings-time-option:hover:not([data-selected='true']) {
  background: var(--control-hover-bg);
}

.settings-time-option[data-selected='true'] {
  color: var(--color-primary-text);
  background: var(--control-active-bg);
}

.settings-time-option[data-selected='true']:hover {
  background: var(--control-accent-hover-bg);
}

.settings-time-option:focus-visible {
  outline: none;
  box-shadow: inset 0 0 0 1px var(--color-primary-text);
}

.settings-time-footer {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 4px;
  padding: 0 2px;
}

.settings-time-quick,
.settings-time-confirm {
  height: 26px;
  padding: 0 8px;
  border: 0;
  border-radius: var(--radius-control);
  font-size: 12px;
  font-weight: 600;
  line-height: 26px;
  cursor: pointer;
  transition:
    background-color var(--motion-duration-fast) var(--motion-ease-standard),
    color var(--motion-duration-fast) var(--motion-ease-standard);
}

.settings-time-quick {
  color: var(--color-text-secondary);
  background: transparent;
}

.settings-time-quick:hover,
.settings-time-quick:focus-visible {
  color: var(--color-text-main);
  background: var(--control-hover-bg);
}

.settings-time-confirm {
  color: var(--color-primary-text);
  background: var(--control-active-bg);
  box-shadow: var(--control-active-shadow);
}

.settings-time-confirm:hover,
.settings-time-confirm:focus-visible {
  background: var(--control-accent-hover-bg);
}

.settings-time-confirm:active {
  background: var(--control-accent-pressed-bg);
}

.settings-time-quick:focus-visible,
.settings-time-confirm:focus-visible {
  outline: none;
  box-shadow: inset 0 0 0 1px var(--color-primary-text);
}

@media (prefers-reduced-motion: reduce) {
  .settings-time-option,
  .settings-time-quick,
  .settings-time-confirm {
    transition: none;
  }
}
</style>
