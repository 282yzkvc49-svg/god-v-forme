// Версия 3.0: действия пользователя — справочник упражнений, шаблоны и программы, тренировка на дату, болезни,
// адаптационная неделя, подробности подходов, замеры тела, дневник самочувствия, «съел другое».
// Все изменения программ касаются только будущего: журнал тренировок хранит копию шаблона (история не меняется).
import { commit, getData } from './store';
import type {
  ExerciseDef, ExerciseLog, MeasureKind, Measurement, PainArea, SetLog, SickPeriod, TaskStatusRec, TemplateVersion, TrainingPlanRec,
  TrainingProgram, WellbeingRec, WorkoutTemplate,
} from './types';
import { addDays, type ISODate } from '../lib/dates';
import { nowStamp, uid } from '../lib/util';
import { today as todayFn } from '../lib/clock';
import { recoveryOf } from '../domain/settings3';

// ------------------------------------------------------------------ справочник упражнений

export function saveExercise(def: ExerciseDef) {
  const now = nowStamp();
  const cur = getData().exercises[def.id];
  return commit([{ store: 'exercises', put: { ...def, source: def.source ?? 'user', status: def.status ?? 'active', createdAt: cur?.createdAt ?? def.createdAt ?? now, updatedAt: now } }]);
}
/** Архив: упражнение не предлагается в новых шаблонах; история и прежние тренировки сохраняются. */
export function setExerciseArchived(def: ExerciseDef, archived: boolean) {
  return saveExercise({ ...def, status: archived ? 'archived' : 'active' });
}

// ------------------------------------------------------------------ шаблоны

/** Новая версия шаблона с даты (по умолчанию — сегодня): прошлые тренировки не меняются. */
export function saveTemplate(t: WorkoutTemplate, effectiveFrom: ISODate = todayFn(), reason: string | null = null) {
  const now = nowStamp();
  const tv: TemplateVersion = { id: `${t.id}@user-${now}`, templateId: t.id, effectiveFrom, template: t, source: 'user', patchId: null, reason: reason ?? 'Изменено вручную', createdAt: now };
  return commit([{ store: 'templateVersions', put: tv }]);
}

// ------------------------------------------------------------------ программы и тренировка на дату

export function saveProgram(p: Omit<TrainingProgram, 'createdAt' | 'updatedAt' | 'source'> & Partial<Pick<TrainingProgram, 'createdAt' | 'source'>>) {
  const now = nowStamp();
  return commit([{ store: 'programs', put: { ...p, source: p.source ?? 'user', createdAt: p.createdAt ?? now, updatedAt: now } }]);
}
export function setProgramArchived(p: TrainingProgram, archived: boolean) {
  return commit([{ store: 'programs', put: { ...p, status: archived ? 'archived' : 'active', updatedAt: nowStamp() } }]);
}
/** Тренировка на дату: шаблон, «rest» (отдых) или null — вернуть по программе/расписанию. */
export function setTrainingOnDate(date: ISODate, templateId: string | null, time: string | null = null, label: string | null = null) {
  if (!templateId) return commit([{ store: 'trainingPlan', del: date }]);
  const rec: TrainingPlanRec = { date, templateId, label, time, note: null, source: 'user', patchId: null, updatedAt: nowStamp() };
  return commit([{ store: 'trainingPlan', put: rec }]);
}

// ------------------------------------------------------------------ болезни и адаптация

export function startSick(from: ISODate, note: string | null = null) {
  const now = nowStamp();
  const s: SickPeriod = { id: uid('sick'), from, to: null, note, createdAt: now, updatedAt: now };
  return commit([{ store: 'sickPeriods', put: s }]);
}
export function saveSick(s: SickPeriod) { return commit([{ store: 'sickPeriods', put: { ...s, updatedAt: nowStamp() } }]); }
export function endSick(id: string, to: ISODate) {
  const s = getData().sickPeriods[id];
  if (!s) return;
  return commit([{ store: 'sickPeriods', put: { ...s, to: to < s.from ? s.from : to, updatedAt: nowStamp() } }]);
}
export function deleteSick(id: string) { return commit([{ store: 'sickPeriods', del: id }]); }

/** Адаптационная неделя после перерыва — только по выбору пользователя. */
export function enableAdaptation(from: ISODate, reason: string) {
  const d = getData();
  const days = recoveryOf(d.settings).adaptationDays;
  const list = (d.settings.adaptations ?? []).filter((a) => a.to < from);
  return commit([{ store: 'settings', put: { ...d.settings, adaptations: [...list, { from, to: addDays(from, days - 1), reason, createdAt: nowStamp() }] } }]);
}
export function cancelAdaptation(from: ISODate) {
  const d = getData();
  return commit([{ store: 'settings', put: { ...d.settings, adaptations: (d.settings.adaptations ?? []).filter((a) => a.from !== from) } }]);
}

// ------------------------------------------------------------------ подходы

/**
 * Подробности подхода. Пустые поля — «не записано»: плановые значения не подставляются.
 * Прежние поля журнала (sets, reps) обновляются вместе — для старых отчётов и статистики.
 */
export function updateSetLog(logId: string, index: number, si: number, patch: Partial<SetLog>) {
  const log = getData().trainingLogs[logId];
  if (!log) return;
  const exercises = log.exercises.map((e): ExerciseLog => {
    if (e.index !== index) return e;
    const n = Math.max(e.sets.length, si + 1);
    const setLogs: SetLog[] = Array.from({ length: n }, (_, i) => e.setLogs?.[i] ?? { done: !!e.sets[i], reps: e.reps?.[i] ?? null });
    setLogs[si] = { ...setLogs[si], ...patch };
    const sets = setLogs.map((x) => !!x.done);
    const reps = setLogs.map((x) => x.reps ?? x.seconds ?? null);
    return { ...e, setLogs, sets, reps };
  });
  const status = log.status === 'skipped' && patch.done ? 'in_progress' : log.status;
  return commit([{ store: 'trainingLogs', put: { ...log, exercises, status, updatedAt: nowStamp() } }]);
}
/** Пропустить упражнение (например, из-за боли) — тренировка продолжается. */
export function skipExercise(logId: string, index: number, reason: 'pain' | 'other' | null, area: PainArea | null = null, note: string | null = null) {
  const log = getData().trainingLogs[logId];
  if (!log) return;
  const exercises = log.exercises.map((e) => (e.index === index ? { ...e, skipped: reason, painArea: reason === 'pain' ? area : null, skipNote: note } : e));
  return commit([{ store: 'trainingLogs', put: { ...log, exercises, updatedAt: nowStamp() } }]);
}

// ------------------------------------------------------------------ замеры тела

export function addMeasurement(date: ISODate, kind: MeasureKind, value: number, note: string | null = null) {
  const now = nowStamp();
  const m: Measurement = { id: uid('m'), date, kind, value, ...(kind === 'waist' ? { waistCm: value } : {}), note, createdAt: now, updatedAt: now };
  return commit([{ store: 'measurements', put: m }]);
}
/** Исправить ошибочное значение или дату. */
export function updateMeasurement(id: string, patch: Partial<Pick<Measurement, 'date' | 'value' | 'note'>>) {
  const m = getData().measurements[id];
  if (!m) return;
  const kind = m.kind ?? 'waist';
  const value = patch.value ?? m.value ?? m.waistCm;
  const { waistCm: _w, ...rest } = m;
  return commit([{ store: 'measurements', put: { ...rest, ...patch, kind, value, ...(kind === 'waist' ? { waistCm: value } : {}), updatedAt: nowStamp() } }]);
}
export function deleteMeasurement(id: string) { return commit([{ store: 'measurements', del: id }]); }

// ------------------------------------------------------------------ самочувствие

export function saveWellbeing(rec: Omit<WellbeingRec, 'updatedAt'>) {
  const empty = [rec.sleepHours, rec.sleepQuality, rec.energy, rec.fatigue, rec.appetite, rec.stress, rec.soreness].every((x) => x == null)
    && !rec.sick && !(rec.pains ?? []).length && !rec.comment?.trim();
  if (empty) return commit([{ store: 'wellbeing', del: rec.date }]);
  return commit([{ store: 'wellbeing', put: { ...rec, comment: rec.comment?.trim() || null, updatedAt: nowStamp() } }]);
}

// ------------------------------------------------------------------ питание: что съедено фактически

export function setMealActual(taskId: string, date: ISODate, actual: TaskStatusRec['actual']) {
  const d = getData();
  const cur = d.taskStatus[taskId];
  // «съел другое»: плановое блюдо не съедено (порция из готовки остаётся в запасах — как «пропустил или заменил»),
  // а в факт КБЖУ идёт съеденное. Убрать замену — вернуть приём в «по плану, без отметки».
  const rec = { ...(cur ?? {}), taskId, date, kind: 'meal', status: actual ? 'skipped' : 'planned', actual, updatedAt: nowStamp() } as TaskStatusRec;
  return commit([{ store: 'taskStatus', put: rec }]);
}
