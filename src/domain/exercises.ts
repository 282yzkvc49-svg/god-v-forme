// Версия 3.0: справочник упражнений. Встроенные (src/data/exercises.json) + свои и импортированные (хранилище exercises).
// Запись в хранилище с тем же id, что у встроенного, — правка встроенного (например, архив). Реестр EXERCISES — живой:
// обновляется при изменении данных (store.emit → syncExercises), поэтому экраны и расчёты видят новые упражнения сразу.
import builtinJson from '../data/exercises.json';
import type { AppData, EquipmentId, Exercise, ExerciseDef, MeasureType, MuscleGroup } from '../state/types';
import { EQUIPMENT_LABELS, MUSCLE_LABELS } from '../state/types';

export const BUILTIN_EXERCISES: ExerciseDef[] = (builtinJson as unknown as ExerciseDef[]).map((e) => ({ ...e, status: 'active', source: 'builtin' }));
const BUILTIN_IDS = new Set(BUILTIN_EXERCISES.map((e) => e.id));

/** Встроенный инвентарь пользователя (по умолчанию): гири 12 и 16 кг, мини-степпер, собственный вес, опора дома. */
export const DEFAULT_EQUIPMENT = { kettlebellsKg: [12, 16], items: ['kettlebell', 'stepper', 'bodyweight', 'home_support'] as EquipmentId[] };

export function kindOf(measure: MeasureType[]): Exercise['kind'] {
  if (measure.includes('minutes')) return 'cardio';
  if (measure.includes('seconds') && !measure.includes('reps')) return 'time';
  return 'reps';
}

/** Описание справочника → прежний формат карточки (для экранов, которые его используют). */
export function toLegacy(d: ExerciseDef): Exercise {
  const muscles = [...d.primary.map((m) => MUSCLE_LABELS[m]), ...d.secondary.map((m) => `${MUSCLE_LABELS[m].toLowerCase()} (косвенно)`)].join(', ') || '—';
  return {
    id: d.id, name: d.name, equipment: d.equipment.map((e) => EQUIPMENT_LABELS[e] ?? e), kind: kindOf(d.measure),
    ...(d.perSide ? { per_side: d.perSide } : {}), figure: d.figure ?? '', muscles, frames: d.frames ?? [],
    steps: d.steps, mistakes: d.mistakes, easier: d.easier, warnings: [...(d.minKgNote ? [d.minKgNote] : []), ...d.precautions], def: d,
  };
}

/** Живой реестр: id → карточка (все, включая архивные — для истории). */
export const EXERCISES: Record<string, Exercise> = {};
let DEFS: Record<string, ExerciseDef> = {};

export function syncExercises(custom: Record<string, ExerciseDef> | null | undefined): void {
  const next: Record<string, ExerciseDef> = {};
  for (const e of BUILTIN_EXERCISES) next[e.id] = e;
  for (const e of Object.values(custom ?? {})) next[e.id] = { ...(next[e.id] ?? {}), ...e, source: e.source ?? (BUILTIN_IDS.has(e.id) ? 'builtin' : 'user') };
  DEFS = next;
  for (const k of Object.keys(EXERCISES)) if (!next[k]) delete EXERCISES[k];
  for (const d of Object.values(next)) EXERCISES[d.id] = toLegacy(d);
}
syncExercises(null);

export function exerciseDef(id: string): ExerciseDef | null { return DEFS[id] ?? null; }
export function allExerciseDefs(): ExerciseDef[] { return Object.values(DEFS); }
export function activeExerciseDefs(): ExerciseDef[] { return Object.values(DEFS).filter((d) => d.status !== 'archived'); }
export function isBuiltinExercise(id: string): boolean { return BUILTIN_IDS.has(id); }

/** Справочник для данных (без глобального реестра): встроенные + хранилище. */
export function exerciseDefsOf(data: Pick<AppData, 'exercises'>): Record<string, ExerciseDef> {
  const out: Record<string, ExerciseDef> = {};
  for (const e of BUILTIN_EXERCISES) out[e.id] = e;
  for (const e of Object.values(data.exercises ?? {})) out[e.id] = { ...(out[e.id] ?? {}), ...e };
  return out;
}

export function equipmentOf(data: Pick<AppData, 'settings'>): { kettlebellsKg: number[]; items: EquipmentId[] } {
  const e = data.settings.equipment;
  return e ? { kettlebellsKg: [...e.kettlebellsKg].sort((a, b) => a - b), items: e.items } : { ...DEFAULT_EQUIPMENT, kettlebellsKg: [...DEFAULT_EQUIPMENT.kettlebellsKg] };
}

/** Чего не хватает из инвентаря для упражнения (пусто — можно выполнять). */
export function missingEquipment(def: Pick<ExerciseDef, 'equipment'>, eq: { items: EquipmentId[] }): EquipmentId[] {
  const have = new Set(['bodyweight', 'home_support', ...eq.items]);
  return def.equipment.filter((x) => !have.has(x));
}

/** Следующая/предыдущая реальная гиря из имеющихся (без несуществующих 13–15 кг). */
export function nextKettlebell(kg: number, eq: { kettlebellsKg: number[] }): number | null {
  return eq.kettlebellsKg.filter((x) => x > kg).sort((a, b) => a - b)[0] ?? null;
}
export function prevKettlebell(kg: number, eq: { kettlebellsKg: number[] }): number | null {
  return eq.kettlebellsKg.filter((x) => x < kg).sort((a, b) => b - a)[0] ?? null;
}

export function muscleText(groups: MuscleGroup[]): string { return groups.map((g) => MUSCLE_LABELS[g]).join(', '); }

export const LEVEL_LABELS: Record<number, string> = { 1: 'начальный', 2: 'средний', 3: 'продвинутый' };
export const MEASURE_LABELS: Record<MeasureType, string> = { reps: 'повторения', seconds: 'секунды', minutes: 'минуты', kg: 'килограммы' };

/** Отдых по умолчанию для упражнения, сек (середина диапазона). */
export function restOf(def: Pick<ExerciseDef, 'restSec'>): number {
  const r = def.restSec;
  return Array.isArray(r) ? Math.round((r[0] + r[1]) / 2) : r;
}

/** Учитывается ли упражнение в подходах по мышцам (кардио, разминка и прогулка — нет). */
export function countsForMuscles(def: Pick<ExerciseDef, 'category'>): boolean {
  return def.category === 'strength' || def.category === 'core' || def.category === 'isometric';
}
