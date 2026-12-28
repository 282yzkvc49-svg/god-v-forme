// Версия 3.0: настройки с значениями по умолчанию. Если поле не задано (старая копия, ещё не было миграции) —
// берётся значение по умолчанию; свои значения пользователя никогда не перезаписываются.
import type { MuscleGroup, ProgressionSettings, RecoverySettings, Reminders, Settings } from '../state/types';
import { DEFAULT_EQUIPMENT } from './exercises';

export const DEFAULT_PROGRESSION: ProgressionSettings = { easyStreak: 2, repStep: 1, holdStepSec: 5, maxSets: 5, repsBeforeKgUp: 12, breakDays: 10 };
export const DEFAULT_RECOVERY: RecoverySettings = { adaptationDays: 7, setsFactor: 0.7, lighterKettlebell: true };
export const DEFAULT_PRIORITY: MuscleGroup[] = ['delts_front', 'delts_side', 'delts_rear', 'upper_back', 'lats', 'chest', 'biceps', 'triceps'];

export function defaultReminders(s: Pick<Settings, 'weighIn'>): Reminders {
  const wd = s.weighIn?.weekday ?? 1;
  const weekdays = [...new Set([1, 3, 5, ...(s.weighIn?.enabled ? [wd] : [])])].sort();
  return {
    weigh: { enabled: s.weighIn?.enabled ?? true, weekdays, time: s.weighIn?.time ?? '07:30' },
    waist: { enabled: true, weekday: wd },
    measure: { enabled: true, dayOfMonth: 1 },
    photoSession: { enabled: true, dayOfMonth: 1 },
    wellbeing: { enabled: true },
  };
}
export function remindersOf(s: Settings): Reminders { return s.reminders ?? defaultReminders(s); }
export function progressionOf(s: Settings): ProgressionSettings { return { ...DEFAULT_PROGRESSION, ...(s.progression ?? {}) }; }
export function recoveryOf(s: Settings): RecoverySettings { return { ...DEFAULT_RECOVERY, ...(s.recovery ?? {}) }; }
export function priorityOf(s: Settings): MuscleGroup[] { return s.priorityMuscles ?? DEFAULT_PRIORITY; }
export function equipmentSettingsOf(s: Settings) { return s.equipment ?? { ...DEFAULT_EQUIPMENT, kettlebellsKg: [...DEFAULT_EQUIPMENT.kettlebellsKg] }; }
