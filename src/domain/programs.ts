// Версия 3.0: шаблоны с любыми id, программы тренировок на период, болезни и адаптационная неделя.
// Тренировка на дату (по убыванию важности): болезнь (пауза) → тренировка на эту дату (импорт/вручную) →
// прежний импорт в planDays → командировка (плановый отдых) → релакс-день → программа на период → обычное расписание.
// История не меняется: журнал хранит копию шаблона на момент тренировки (templateSnapshot).
import type { AppData, SickPeriod, TemplateId, TrainingProgram, WorkoutTemplate } from '../state/types';
import { TEMPLATE_IDS } from '../state/types';
import { addDays, diffDays, isoWeekday, range, type ISODate } from '../lib/dates';
import { TEMPLATE_NAMES, templateVersionFor } from './templates';
import { equipmentSettingsOf, recoveryOf } from './settings3';
import { isRelaxDate, tripList, tripOn } from './trips';

/** Все шаблоны: встроенные и свои (по истории версий). Архивные — только по запросу. */
export function templateIdsOf(data: AppData, opts: { archived?: boolean; date?: ISODate } = {}): TemplateId[] {
  const ids = new Set<string>(TEMPLATE_IDS);
  for (const v of Object.values(data.templateVersions)) ids.add(v.templateId);
  const date = opts.date ?? '9999-12-31';
  return [...ids].filter((id) => {
    if (opts.archived) return true;
    const t = templateVersionFor(data, id, date)?.template;
    return !!t && !t.archived;
  }).sort((a, b) => {
    const ia = TEMPLATE_IDS.indexOf(a), ib = TEMPLATE_IDS.indexOf(b);
    if (ia >= 0 || ib >= 0) return (ia < 0 ? 99 : ia) - (ib < 0 ? 99 : ib);
    return a.localeCompare(b);
  });
}

export function templateName(data: AppData, id: string, date?: ISODate): string {
  const t = templateVersionFor(data, id, date ?? '9999-12-31')?.template;
  return t?.name ?? TEMPLATE_NAMES[id] ?? id;
}

// ------------------------------------------------------------------ болезни

export function sickList(data: AppData): SickPeriod[] {
  return Object.values(data.sickPeriods ?? {}).sort((a, b) => a.from.localeCompare(b.from));
}
export function sickOn(data: AppData, date: ISODate): SickPeriod | null {
  return sickList(data).find((s) => s.from <= date && (s.to == null || s.to >= date)) ?? null;
}
/** Дни болезни в периоде (для статистики: не ухудшают процент выполнения). */
export function sickDates(data: AppData, from: ISODate, to: ISODate): Set<ISODate> {
  const out = new Set<ISODate>();
  for (const s of sickList(data)) {
    const a = s.from > from ? s.from : from;
    const b = s.to == null || s.to > to ? to : s.to;
    if (a <= b) for (const d of range(a, b)) out.add(d);
  }
  return out;
}

// ------------------------------------------------------------------ программы

export function programList(data: AppData, opts: { archived?: boolean } = {}): TrainingProgram[] {
  return Object.values(data.programs ?? {}).filter((p) => opts.archived || p.status !== 'archived').sort((a, b) => a.from.localeCompare(b.from) || a.createdAt.localeCompare(b.createdAt));
}
/** Программа, действующая на дату: последняя начавшаяся (до даты окончания включительно). */
export function programOn(data: AppData, date: ISODate): TrainingProgram | null {
  let best: TrainingProgram | null = null;
  for (const p of programList(data)) {
    if (p.from > date || (p.to != null && p.to < date)) continue;
    if (!best || p.from > best.from || (p.from === best.from && p.createdAt > best.createdAt)) best = p;
  }
  return best;
}
/** Не проводится тренировка по очереди: командировка, болезнь, релакс-день. */
function offDay(data: AppData, date: ISODate): boolean {
  return !!tripOn(tripList(data), date) || !!sickOn(data, date) || isRelaxDate(data.settings, date);
}
/** Шаблон программы на дату. Очередь (rotation) идёт только по проведённым дням — пропуски из-за поездок и болезни её не сдвигают. */
export function programTemplateOn(data: AppData, p: TrainingProgram, date: ISODate): { templateId: string; time: string | null } | null {
  const e = p.schedule.find((x) => x.weekday === isoWeekday(date));
  if (!e) return null;
  if (e.templateId !== 'rotation') return { templateId: e.templateId, time: e.time ?? null };
  if (!p.rotation.length) return null;
  const rotDays = new Set(p.schedule.filter((x) => x.templateId === 'rotation').map((x) => x.weekday));
  let n = 0;
  for (let d = p.from; d < date; d = addDays(d, 1)) if (rotDays.has(isoWeekday(d)) && !offDay(data, d)) n++;
  return { templateId: p.rotation[n % p.rotation.length], time: e.time ?? null };
}

// ------------------------------------------------------------------ адаптационная неделя

export function adaptationOn(data: AppData, date: ISODate): { from: ISODate; to: ISODate; reason: string } | null {
  return (data.settings.adaptations ?? []).find((a) => a.from <= date && a.to >= date) ?? null;
}
/** Шаблон в адаптационную неделю: меньше подходов, гиря на ступень легче (только из имеющихся). */
export function adaptTemplate(data: AppData, t: WorkoutTemplate): WorkoutTemplate {
  const r = recoveryOf(data.settings);
  const bells = equipmentSettingsOf(data.settings).kettlebellsKg.slice().sort((a, b) => a - b);
  return {
    ...t,
    description: `Адаптационная неделя: ${Math.round(r.setsFactor * 100)}% подходов${r.lighterKettlebell ? ', гиря на ступень легче' : ''}. ${t.description}`,
    items: t.items.map((it) => {
      const sets = it.minutes != null ? it.sets : Math.max(1, Math.round(it.sets * r.setsFactor));
      let kg = it.kettlebellKg ?? null;
      if (kg != null && r.lighterKettlebell) kg = bells.filter((x) => x < kg!).pop() ?? kg;
      return { ...it, sets, ...(kg != null ? { kettlebellKg: kg, weightKg: [kg, kg] as [number, number] } : {}) };
    }),
  };
}

/** Перерыв в тренировках к дате: дней с последней проведённой силовой (или любой) и причина. */
export function breakBefore(data: AppData, today: ISODate): { days: number; reason: 'trip' | 'sick' | 'other' } | null {
  const done = Object.values(data.trainingLogs).filter((l) => l.status === 'done' && l.date < today).map((l) => l.date).sort();
  const last = done[done.length - 1];
  if (!last) return null;
  const days = diffDays(today, last);
  let trip = 0, sick = 0;
  for (let d = addDays(last, 1); d < today; d = addDays(d, 1)) { if (tripOn(tripList(data), d)) trip++; else if (sickOn(data, d)) sick++; }
  return { days, reason: sick >= trip && sick > 0 ? 'sick' : trip > 0 ? 'trip' : 'other' };
}

/** Шаблон тренировки на дату с учётом адаптационной недели (для силовых). */
export function workoutTemplate(data: AppData, templateId: string, date: ISODate): WorkoutTemplate | null {
  const t = templateVersionFor(data, templateId, date)?.template ?? null;
  if (!t) return null;
  return adaptationOn(data, date) && t.type === 'strength' ? adaptTemplate(data, t) : t;
}
