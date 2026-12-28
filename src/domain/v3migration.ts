// Версия 3.0 (данные v11): переход без потери данных.
//  1. Внутренняя резервная копия всех данных до изменений (backups, id v3-…), её можно сохранить файлом и восстановить.
//  2. Замеры талии → общий формат замеров (kind 'waist', value), id и даты сохраняются.
//  3. Тренировки на даты из прежних импортов (planDays.training) → отдельное хранилище trainingPlan: пересчёт меню их больше не стирает.
//  4. Настройки дополняются значениями по умолчанию; уже заданные пользователем — не меняются.
// История (отметки, тренировки, подходы, вес, фото, питание, закупки, готовки, командировки) не трогается.
import type { Op } from '../state/idb';
import type { AppData, BackupRec, Measurement, Settings, TrainingPlanRec } from '../state/types';
import type { ISODate } from '../lib/dates';
import { DEFAULT_EQUIPMENT } from './exercises';
import { DEFAULT_PRIORITY, DEFAULT_PROGRESSION, DEFAULT_RECOVERY, defaultReminders } from './settings3';
import { TEMPLATE } from './catalog';

export const V3_BACKUP_PREFIX = 'v3-';
export interface V11Helpers { toStores: (d: AppData) => Record<string, any[]>; apply: (d: AppData, ops: Op[]) => AppData }

export function planV11Ops(data: AppData, _today: ISODate, now: string, appVersion: string, h: V11Helpers): Op[] {
  // уже переходили (копия восстановлена после перехода или был откат сборки на 2.0.1): новой копии не делаем,
  // но дозаполняем недостающее (записи, сделанные в 2.0.1), — каждый шаг ниже меняет только то, чего ещё нет
  const again = Object.keys(data.backups ?? {}).some((id) => id.startsWith(V3_BACKUP_PREFIX));
  const ops: Op[] = [];
  if (!again) {
    const backup: BackupRec = {
      id: `${V3_BACKUP_PREFIX}${now}`, createdAt: now, reason: 'Перед обновлением до версии 3.0 (справочник упражнений, программы, замеры, самочувствие)',
      appVersion, fromMenu: data.settings.weekly ? 'weekly' : data.settings.plan?.menuId ?? null, toMenu: data.settings.weekly ? 'weekly' : data.settings.plan?.menuId ?? null,
      stores: h.toStores(data) as Record<string, any[]>,
    };
    ops.push({ store: 'backups', put: backup });
  }
  // замеры
  for (const m of Object.values(data.measurements ?? {})) {
    if (m.kind && m.value != null) continue;
    if (m.waistCm == null) continue;
    // waistCm остаётся: так запись читает и версия 2.0 (на случай отката сборки)
    const next: Measurement = { id: m.id, date: m.date, kind: 'waist', value: m.waistCm, waistCm: m.waistCm, note: m.note ?? null, createdAt: m.createdAt, updatedAt: now };
    ops.push({ store: 'measurements', put: next });
  }
  // тренировки на даты из прежних импортов
  for (const d of Object.values(data.planDays)) {
    if (!d.training || data.trainingPlan?.[d.date]) continue;
    const rec: TrainingPlanRec = {
      date: d.date, templateId: d.training.templateId, label: d.training.label, time: d.training.time ?? null, note: null,
      source: d.source === 'import' ? 'import' : 'plan', patchId: d.patchId ?? null, updatedAt: now,
    };
    ops.push({ store: 'trainingPlan', put: rec });
  }
  // настройки: только недостающее
  const s = data.settings;
  const protein = Number((TEMPLATE.source as { protein_target?: number }).protein_target ?? 165);
  const settings: Settings = {
    ...s,
    profile: s.profile ?? { age: 37, heightCm: 182, sex: 'm' },
    equipment: s.equipment ?? { kettlebellsKg: [...DEFAULT_EQUIPMENT.kettlebellsKg], items: [...DEFAULT_EQUIPMENT.items] },
    reminders: s.reminders ?? defaultReminders(s),
    reportIncludePhotos: s.reportIncludePhotos ?? false,
    progression: s.progression ?? { ...DEFAULT_PROGRESSION },
    recovery: s.recovery ?? { ...DEFAULT_RECOVERY },
    nutritionTargets: s.nutritionTargets ?? { kcal: s.goals.kcalReference, proteinG: protein, fatG: null, carbsG: null, fiberG: null, from: null },
    priorityMuscles: s.priorityMuscles ?? [...DEFAULT_PRIORITY],
    adaptations: s.adaptations ?? [],
  };
  if (JSON.stringify(settings) !== JSON.stringify(s)) ops.push({ store: 'settings', put: settings });
  return ops;
}
