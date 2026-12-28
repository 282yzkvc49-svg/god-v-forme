// Версия 3.0: мышечный баланс — нагрузка по 17 группам мышц по фактическим отметкам подходов.
// Прямые подходы (мышца — основная в упражнении) и косвенные (вспомогательная) считаются отдельно и не складываются.
// План — подходы по шаблонам тренировок периода (срок которых наступил). Цвет — сравнение факта с вашим планом,
// а не оценка восстановления: приложение не делает медицинских выводов.
import type { AppData, MuscleGroup } from '../state/types';
import { MUSCLE_GROUPS } from '../state/types';
import { addDays, diffDays, isoWeekday, type ISODate } from '../lib/dates';
import { countsForMuscles, exerciseDefsOf } from './exercises';
import { trainingRows } from './stats';
import { priorityOf } from './settings3';

export type LoadLevel = 'none' | 'indirect' | 'low' | 'mid' | 'ok' | 'high' | 'unplanned';
export const LOAD_LABELS: Record<LoadLevel, string> = {
  none: 'нет нагрузки и нет в плане', indirect: 'только косвенно', low: 'меньше половины плана', mid: '50–89 % плана', ok: 'по плану (90–130 %)', high: 'больше плана (свыше 130 %)', unplanned: 'не было в плане, но выполнено',
};

export interface MuscleExercise { exerciseId: string; direct: boolean; sets: number; plannedSets: number; trainings: number }
export interface MuscleStat {
  group: MuscleGroup;
  priority: boolean;
  /** Тренировок, где группа работала прямо или косвенно (с отмеченными подходами). */
  trainings: number;
  directSets: number;
  indirectSets: number;
  plannedDirect: number;
  plannedIndirect: number;
  /** Тренировки с быстрой отметкой — подходы не записаны, в подходы не включены. */
  quickTrainings: number;
  lastDate: ISODate | null;
  level: LoadLevel;
  pct: number | null;
  exercises: MuscleExercise[];
}

/** Фактическое упражнение пункта: замена (вариант) или упражнение шаблона. */
function rowsFor(data: AppData, from: ISODate, to: ISODate, today: ISODate) {
  return trainingRows(data, from, to, today).filter((r) => r.status !== 'trip_rest');
}

export function muscleStats(data: AppData, from: ISODate, to: ISODate, today: ISODate): MuscleStat[] {
  const defs = exerciseDefsOf(data);
  const prio = new Set(priorityOf(data.settings));
  const m = new Map<MuscleGroup, MuscleStat>();
  for (const g of MUSCLE_GROUPS) m.set(g, { group: g, priority: prio.has(g), trainings: 0, directSets: 0, indirectSets: 0, plannedDirect: 0, plannedIndirect: 0, quickTrainings: 0, lastDate: null, level: 'none', pct: null, exercises: [] });
  const ex = (s: MuscleStat, id: string, direct: boolean) => {
    let e = s.exercises.find((x) => x.exerciseId === id && x.direct === direct);
    if (!e) { e = { exerciseId: id, direct, sets: 0, plannedSets: 0, trainings: 0 }; s.exercises.push(e); }
    return e;
  };
  for (const r of rowsFor(data, from, to, today)) {
    const date = r.actualDate ?? r.plannedDate;
    const due = (data.taskMoves[r.taskId]?.toDate ?? r.plannedDate) <= today;
    const log = data.trainingLogs[r.taskId];
    const touched = new Set<MuscleGroup>();
    for (const e of r.exercises) {
      const el = log?.exercises.find((x) => x.index === e.index);
      const id = e.variantId ?? e.exerciseId;
      const def = defs[id] ?? defs[e.exerciseId];
      if (!def || !countsForMuscles(def)) continue;
      const done = e.setsDone; // отмеченные до пропуска подходы — факт
      const planned = due && r.status !== 'postponed' ? e.plannedSets : 0;
      for (const [groups, direct] of [[def.primary, true], [def.secondary, false]] as const) {
        for (const g of groups) {
          const s = m.get(g)!;
          if (direct) { s.directSets += done; s.plannedDirect += planned; } else { s.indirectSets += done; s.plannedIndirect += planned; }
          const x = ex(s, id, direct);
          x.sets += done; x.plannedSets += planned;
          if (done > 0) { x.trainings++; touched.add(g); }
          else if (r.quick && (r.status === 'done')) touched.add(g);
        }
      }
    }
    for (const g of touched) {
      const s = m.get(g)!;
      if (r.quick && r.setsDone === 0) s.quickTrainings++; else s.trainings++;
      if (r.status === 'done' || r.status === 'in_progress') if (!s.lastDate || date > s.lastDate) s.lastDate = date;
    }
  }
  for (const s of m.values()) {
    s.exercises.sort((a, b) => Number(b.direct) - Number(a.direct) || b.sets - a.sets);
    if (s.plannedDirect > 0) {
      s.pct = Math.round((s.directSets / s.plannedDirect) * 100);
      s.level = s.pct < 50 ? 'low' : s.pct < 90 ? 'mid' : s.pct <= 130 ? 'ok' : 'high';
    } else if (s.directSets > 0) s.level = 'unplanned';
    else if (s.indirectSets > 0) s.level = 'indirect';
    else s.level = s.plannedIndirect > 0 ? 'low' : 'none';
  }
  return MUSCLE_GROUPS.map((g) => m.get(g)!);
}

/** Начало недели (понедельник). */
export function weekStart(d: ISODate): ISODate { return addDays(d, 1 - isoWeekday(d)); }

/** Динамика: прямые/косвенные подходы по неделям (n последних недель, текущая — последняя). */
export function muscleWeeks(data: AppData, today: ISODate, n = 8): { from: ISODate; to: ISODate; stats: MuscleStat[] }[] {
  const out: { from: ISODate; to: ISODate; stats: MuscleStat[] }[] = [];
  const w0 = weekStart(today);
  for (let i = n - 1; i >= 0; i--) {
    const from = addDays(w0, -7 * i), to = addDays(from, 6);
    out.push({ from, to, stats: muscleStats(data, from, to, today) });
  }
  return out;
}

/** Текущий и прошлый календарный месяц. */
export function muscleMonths(data: AppData, today: ISODate): { cur: MuscleStat[]; prev: MuscleStat[]; curFrom: ISODate; prevFrom: ISODate; prevTo: ISODate } {
  const curFrom = `${today.slice(0, 8)}01`;
  const prevTo = addDays(curFrom, -1);
  const prevFrom = `${prevTo.slice(0, 8)}01`;
  return { cur: muscleStats(data, curFrom, today, today), prev: muscleStats(data, prevFrom, prevTo, today), curFrom, prevFrom, prevTo };
}

export function daysAgo(today: ISODate, d: ISODate | null): number | null { return d ? diffDays(today, d) : null; }
