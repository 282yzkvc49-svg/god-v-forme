// Задачи дня строятся из плана (PlanDay, события готовки и закупок), настроек (взвешивание, фото,
// контейнеры) и пользовательских задач. Статусы и переносы хранятся отдельно и план не меняют.
import type {
  AppData, CookingEvent, MealSlot, PlanDay, PlanTraining, ShoppingEvent, TaskKind, TaskStatus, TemplateId,
} from '../state/types';
import { MEAL_LABELS, MEAL_SLOTS } from '../state/types';
import {
  addDays, diffDays, isoWeekday, isWeekend, timeToMinutes, type ISODate,
} from '../lib/dates';
import { isStrength, TEMPLATE_NAMES } from './templates';
import { DISHES, PRODUCTS, fmtAmount } from './catalog';
import { daysAfterTrip, isRelaxDate, relaxDatesBetween, tripDates, tripList, tripOn, tripTrainingNote } from './trips';
import { adaptationOn, programOn, programTemplateOn, sickOn, templateName } from './programs';
import { remindersOf } from './settings3';
import { daysInMonth } from '../lib/dates';

export interface DayTask {
  id: string;
  kind: TaskKind;
  originDate: ISODate;
  date: ISODate;
  title: string;
  subtitle?: string | null;
  time?: string | null;
  sortMin: number;
  slot?: MealSlot;
  dish?: string;
  templateId?: TemplateId;
  eventId?: string;
  customId?: string;
  movable: boolean;
  optional?: boolean;
  postponed?: boolean;
  movedFrom?: ISODate | null;
  movedTo?: ISODate | null;
  /** Командировка: плановый отдых вместо тренировки, командировочный приём пищи. */
  tripId?: string | null;
}

export type DisplayStatus = 'planned' | 'done' | 'skipped' | 'in_progress' | 'postponed' | 'unknown' | 'rest';

const BOX_SLOTS: MealSlot[] = ['breakfast', 'lunch', 'snack'];

export function planDay(data: AppData, date: ISODate): PlanDay | null {
  return data.planDays[date] ?? null;
}

export function isRelaxDay(data: AppData, date: ISODate): boolean {
  return !!data.planDays[date]?.relax;
}

export function cookingEventsOn(data: AppData, date: ISODate): CookingEvent[] {
  return Object.values(data.cookingEvents).filter((e) => e.date === date);
}

export function shoppingEventsOn(data: AppData, date: ISODate): ShoppingEvent[] {
  return Object.values(data.shoppingEvents).filter((e) => e.date === date);
}

function trainingTime(data: AppData, date: ISODate, planTime?: string | null): string {
  if (planTime) return planTime;
  return isWeekend(date) ? data.settings.trainingTimeWeekend : data.settings.trainingTimeWeekday;
}

/** Сколько дней недели из списка в интервале [from, to). */
function countWeekdays(from: ISODate, to: ISODate, days: number[]): number {
  const n = diffDays(to, from);
  if (n <= 0) return 0;
  let count = Math.floor(n / 7) * days.length;
  for (let i = Math.floor(n / 7) * 7; i < n; i++) if (days.includes(isoWeekday(addDays(from, i)))) count++;
  return count;
}

export interface ScheduledTraining extends PlanTraining {
  note?: string | null;
  /** Почему день отличается от обычной схемы. */
  reason?: 'trip' | 'after_trip' | 'relax' | 'sick' | 'plan' | 'program' | 'adaptation' | null;
  programId?: string | null;
  tripId?: string | null;
  /** Что было бы по обычной схеме (для отчёта: «Силовая Б → плановый отдых»). */
  replaced?: TemplateId | null;
}

type BaseKind = 'strength' | 'stepper' | 'recovery' | 'rest';

function baseKind(tr: AppData['settings']['training'], date: ISODate): BaseKind {
  const wd = isoWeekday(date);
  if (tr.strengthDays.includes(wd)) return 'strength';
  if (tr.cardioDays.includes(wd)) return 'stepper';
  return wd === 7 ? 'rest' : 'recovery';
}

/** Силовые дни в [from, to), которые не проводятся: командировка, релакс-день, первый день после поездки. */
function skippedStrength(data: AppData, from: ISODate, to: ISODate): number {
  const tr = data.settings.training;
  const trips = tripList(data);
  const skip = new Set<ISODate>();
  const consider = (d: ISODate) => { if (d >= from && d < to && tr.strengthDays.includes(isoWeekday(d))) skip.add(d); };
  for (const t of trips) { for (const d of tripDates(t)) consider(d); if (!t.trainNextDay) consider(addDays(t.to, 1)); }
  for (const d of relaxDatesBetween(data.settings, from, addDays(to, -1))) consider(d);
  return skip.size;
}

/**
 * Тренировка на дату: своё расписание (по умолчанию силовые пн/ср/пт с чередованием А/Б, степпер вт/сб,
 * чт — восстановление, вс — отдых), не зависит от даты старта питания.
 * Командировка — плановый отдых (прогулка по желанию); первый день дома — восстановление; силовые
 * не переносятся и не удваиваются, чередование А/Б продолжается по проведённым дням.
 * Импортированный план может переопределить конкретный день.
 */
export function scheduledTraining(data: AppData, date: ISODate): ScheduledTraining | null {
  // версия 3.0: болезнь — тренировки на паузе (не переносятся, процент выполнения не страдает)
  const sick = sickOn(data, date);
  if (sick) return { templateId: 'rest', label: 'Болезнь: тренировки на паузе', time: null, reason: 'sick', note: 'Восстанавливайтесь. Пропущенное не переносится и не компенсируется.' };
  // тренировка на эту дату (импорт или вручную) — отдельное хранилище, пересчёт меню её не стирает
  const tp = data.trainingPlan?.[date];
  if (tp) return { templateId: tp.templateId, label: tp.label || (tp.templateId === 'rest' ? 'Отдых' : templateName(data, tp.templateId, date)), time: tp.time ?? null, note: tp.note ?? null, reason: 'plan' };
  const override = data.planDays[date]?.training;
  if (override) return override;
  const program = programOn(data, date);
  const tr = data.settings.training;
  if (!program && (!tr || date < tr.startDate)) return null;
  let base: BaseKind;
  let baseId: TemplateId | 'rest';
  let progTime: string | null = null;
  if (program) {
    const pt = programTemplateOn(data, program, date);
    baseId = pt?.templateId ?? 'rest';
    progTime = pt?.time ?? null;
    base = baseId === 'rest' ? 'rest' : isStrength(baseId) ? 'strength' : baseId === 'recovery' ? 'recovery' : 'stepper';
  } else {
    base = baseKind(tr, date);
    const strengthId = (): TemplateId => ((countWeekdays(tr.startDate, date, tr.strengthDays) - skippedStrength(data, tr.startDate, date)) % 2 === 0 ? 'strength_a' : 'strength_b');
    baseId = base === 'strength' ? strengthId() : base === 'stepper' ? 'stepper' : base === 'recovery' ? 'recovery' : 'rest';
  }
  const trips = tripList(data);
  const trip = tripOn(trips, date);
  if (trip) {
    return { templateId: 'recovery', label: `Командировка (${trip.city}): плановый отдых`, time: null, note: tripTrainingNote(trip), reason: 'trip', tripId: trip.id, replaced: baseId === 'rest' || baseId === 'recovery' ? null : baseId };
  }
  if (isRelaxDate(data.settings, date)) {
    return { templateId: 'rest', label: 'Релакс-день, отдых', time: null, reason: 'relax', replaced: baseId === 'rest' || baseId === 'recovery' ? null : baseId };
  }
  const after = daysAfterTrip(trips, date, 3);
  // поездка, после которой на следующий день — тренировка по схеме, по самочувствию
  const byFeel = after === 1 && !!tripOn(trips, addDays(date, -1))?.trainNextDay;
  if (after === 1 && !byFeel) {
    if (base === 'rest') return { templateId: 'rest', label: TEMPLATE_NAMES.rest ?? 'Отдых', time: null, reason: 'after_trip' };
    return { templateId: 'recovery', label: 'Восстановление после командировки', time: null, note: 'Прогулка по самочувствию; силовую не переносим и не удваиваем.', reason: 'after_trip', replaced: baseId === 'recovery' ? null : baseId as TemplateId };
  }
  const pid = program?.id ?? null;
  const name = (id: string) => templateName(data, id, date);
  const adapt = adaptationOn(data, date);
  if (base === 'strength') {
    const id = baseId as TemplateId;
    if (after === 2 || byFeel) return { templateId: id, label: `${name(id)} по самочувствию`, time: progTime, note: `${byFeel ? 'Первый день после поездки' : 'Второй день после поездки'}: обычные веса, без форсирования; если тяжело — меньше подходов или прогулка.`, reason: 'after_trip', programId: pid };
    if (adapt) return { templateId: id, label: `${name(id)} (адаптационная неделя)`, time: progTime, note: 'Адаптационная неделя после перерыва: меньше подходов, гиря на ступень легче.', reason: 'adaptation', programId: pid };
    return { templateId: id, label: name(id), time: progTime, reason: program ? 'program' : null, programId: pid };
  }
  if (base === 'stepper') {
    const id = baseId as TemplateId;
    if (id !== 'stepper') return { templateId: id, label: name(id), time: progTime, reason: program ? 'program' : null, programId: pid };
    return after != null
      ? { templateId: 'stepper', label: 'Степпер 15–20 минут или прогулка', time: null, reason: 'after_trip' }
      : { templateId: 'stepper', label: name('stepper'), time: progTime, reason: program ? 'program' : null, programId: pid };
  }
  if (base === 'recovery') return { templateId: 'recovery', label: name('recovery'), time: progTime, reason: program ? 'program' : null, programId: pid };
  return { templateId: 'rest', label: 'Отдых', time: null, reason: program ? 'program' : null, programId: pid };
}

/** Что достать из морозилки вечером date: сырое к завтрашней готовке и готовые порции к завтрашним приёмам. */
export function thawList(data: AppData, date: ISODate): string[] {
  const out: string[] = [];
  if (tripOn(tripList(data), date)) return out; // в командировке — некому перекладывать
  const next = addDays(date, 1);
  for (const e of Object.values(data.cookingEvents)) {
    const cookDay = e.date;
    // к утренней готовке — накануне вечером; к вечерней — тоже накануне (сутки в холодильнике)
    if (cookDay !== next) continue;
    for (const t of e.thawProducts ?? []) out.push(`${PRODUCTS[t.productId]?.name ?? t.productId} — ${fmtAmount(t.qty, PRODUCTS[t.productId]?.unit ?? 'g')} (к готовке ${e.time ?? ''})`.replace(' ()', ''));
  }
  const plan = data.planDays[next];
  if (plan?.mealCards) {
    for (const slot of MEAL_SLOTS) {
      for (const p of plan.mealCards[slot].parts) {
        if (p.storage !== 'freeze' || p.thawOn !== date) continue;
        const d = DISHES[p.dishId];
        out.push(`${d?.title ?? p.dishId} — ${d?.unit === 'g' ? `${Math.round(p.qty)} г` : `${p.qty} порц.`} (${MEAL_LABELS[slot].toLowerCase()})`);
      }
    }
  }
  return out;
}

function isPostponed(data: AppData, originDate: ISODate, templateId: string): boolean {
  const start = data.settings.trainingStartDate;
  if (!start || originDate >= start) return false;
  if (isStrength(templateId)) return true;
  return templateId === 'stepper' && data.settings.postponeCardio;
}


/** Задачи, запланированные на дату (до учёта переносов). */
export function baseTasksForDate(data: AppData, date: ISODate): DayTask[] {
  const out: DayTask[] = [];
  const s = data.settings;
  const plan = data.planDays[date];
  const weekend = isWeekend(date);
  const installDate = data.meta?.installDate ?? '0000-00-00';

  if (plan && (plan.tripId || !plan.relax) && plan.meals) {
    for (const slot of MEAL_SLOTS) {
      const dish = plan.meals[slot];
      if (!dish) continue;
      const time = weekend || plan.tripId ? null : s.mealTimes[slot];
      out.push({
        id: `meal:${date}:${slot}`, kind: 'meal', originDate: date, date, slot, dish,
        title: MEAL_LABELS[slot], time, subtitle: plan.tripId ? 'командировка — выберите подходящий вариант' : null,
        sortMin: timeToMinutes(s.mealTimes[slot]) ?? 0,
        movable: false, tripId: plan.tripId ?? null,
      });
    }
  }

  const log = data.trainingLogs[`train:${date}`];
  const training = scheduledTraining(data, date) ?? (log ? { templateId: log.templateId, label: templateName(data, log.templateId, date), time: null } : null);
  if (training && training.templateId !== 'rest') {
    const tid = (log?.templateId ?? training.templateId) as TemplateId;
    const time = tid === 'recovery' ? null : trainingTime(data, date, training.time);
    const sched = training as ScheduledTraining;
    out.push({
      id: `train:${date}`, kind: 'training', originDate: date, date, templateId: tid,
      title: log && log.templateId !== training.templateId ? templateName(data, tid, date) : training.label || templateName(data, tid, date),
      subtitle: sched.note ?? null,
      time, sortMin: timeToMinutes(time) ?? 1100,
      movable: sched.reason !== 'trip', optional: tid === 'recovery', postponed: isPostponed(data, date, tid),
      tripId: sched.tripId ?? null,
    });
  }

  for (const e of cookingEventsOn(data, date)) {
    if (e.eventType !== 'meal_prep') continue;
    const subtitle = e.items?.length
      ? e.items.filter((i) => DISHES[i.dishId]?.unit === 'portion' && DISHES[i.dishId]?.category === 'main').map((i) => `${DISHES[i.dishId].short} ×${i.qty}`).join(', ')
      : e.dishes.map((d) => d.text).join(', ');
    out.push({
      id: `cook:${e.id}`, kind: 'cooking', originDate: date, date, eventId: e.id,
      title: e.kind === 'quick' ? 'Быстрая готовка' : 'Готовка', subtitle, time: e.time ?? null,
      sortMin: timeToMinutes(e.time) ?? (weekend ? 700 : 1090), movable: true,
    });
  }

  for (const e of shoppingEventsOn(data, date)) {
    out.push({
      id: `shop:${e.id}`, kind: 'shopping', originDate: date, date, eventId: e.id,
      title: e.kind === 'topup' ? 'Докупка свежего' : e.kind === 'trip' ? 'Перекусы в поездку' : 'Закупка', subtitle: e.lines ? `${e.title}: ${e.lines.length} поз.` : e.title,
      time: e.time ?? null, sortMin: timeToMinutes(e.time) ?? (weekend ? 650 : 1080), movable: true,
    });
  }

  const thaw = thawList(data, date);
  if (thaw.length) {
    out.push({
      id: `thaw:${date}`, kind: 'thaw', originDate: date, date, title: 'Разморозка на завтра',
      subtitle: `переложить из морозилки в холодильник: ${thaw.length} поз.`, sortMin: 1300, movable: false,
    });
  }

  if (s.containersEnabled && !plan?.relax && !plan?.tripId) {
    const tomorrow = addDays(date, 1);
    const tp = data.planDays[tomorrow];
    if (tp && !tp.relax && !tp.tripId && tp.meals && !isWeekend(tomorrow)) {
      out.push({
        id: `box:${date}`, kind: 'containers', originDate: date, date,
        title: 'Подготовить контейнеры на завтра', subtitle: BOX_SLOTS.map((sl) => MEAL_LABELS[sl].toLowerCase()).join(', '),
        sortMin: 1305, movable: false,
      });
    }
  }

  // версия 3.0: взвешивание по выбранным дням недели (по умолчанию 3 раза), талия раз в неделю, замеры и фотосессия раз в месяц
  const rem = remindersOf(s);
  const wd = isoWeekday(date);
  const dom = Number(date.slice(8, 10));
  const monthDay = (d: number) => Math.min(d, daysInMonth(Number(date.slice(0, 4)), Number(date.slice(5, 7))));
  const onTrip = !!plan?.tripId;
  if (rem.weigh.enabled && rem.weigh.weekdays.includes(wd) && date >= installDate) {
    out.push({
      id: `weigh:${date}`, kind: 'weigh', originDate: date, date, title: 'Взвешивание', subtitle: 'утром, натощак, после туалета',
      time: rem.weigh.time, sortMin: timeToMinutes(rem.weigh.time) ?? 450, movable: true, optional: onTrip,
    });
  }
  if (rem.waist.enabled && rem.waist.weekday === wd && date >= installDate && !onTrip) {
    out.push({
      id: `waist:${date}`, kind: 'measure', originDate: date, date, title: 'Замер талии', subtitle: 'на уровне пупка, утром, на выдохе',
      sortMin: (timeToMinutes(rem.weigh.time) ?? 450) + 3, movable: true,
    });
  }
  if (rem.measure.enabled && dom === monthDay(rem.measure.dayOfMonth) && date >= installDate && !onTrip) {
    out.push({
      id: `measure:${date}`, kind: 'measure', originDate: date, date, title: 'Замеры тела', subtitle: 'обхваты раз в месяц — по инструкции в «Мои параметры»',
      sortMin: (timeToMinutes(rem.weigh.time) ?? 450) + 4, movable: true,
    });
  }
  if (rem.photoSession.enabled && dom === monthDay(rem.photoSession.dayOfMonth) && date >= installDate && !onTrip) {
    out.push({
      id: `photoset:${date}`, kind: 'photo', originDate: date, date, title: 'Фотосессия прогресса', subtitle: 'раз в месяц: спереди, сбоку слева и справа, со спины',
      sortMin: (timeToMinutes(rem.weigh.time) ?? 450) + 6, movable: true,
    });
  }

  if (s.photo.enabled && isoWeekday(date) === s.photo.weekday && date >= installDate) {
    out.push({
      id: `photo:${date}`, kind: 'photo', originDate: date, date, title: 'Фото прогресса', subtitle: 'раз в неделю, при одинаковом свете',
      sortMin: (timeToMinutes(s.weighIn.time) ?? 450) + 5, movable: true,
    });
  }

  for (const c of Object.values(data.customTasks)) {
    if (c.date !== date) continue;
    out.push({
      id: `custom:${c.id}`, kind: c.kind === 'training' ? 'training' : 'custom', originDate: date, date, customId: c.id,
      templateId: c.templateId ?? undefined,
      title: c.title, subtitle: c.note ?? null, time: c.time ?? null, sortMin: timeToMinutes(c.time) ?? 1350, movable: true,
    });
  }
  return out;
}

/** Найти задачу по id (нужно для перенесённых задач). */
export function taskById(data: AppData, taskId: string): DayTask | null {
  const [kind, a] = taskId.split(':');
  let origin: ISODate | null = null;
  if (kind === 'meal' || kind === 'train' || kind === 'box' || kind === 'thaw' || kind === 'weigh' || kind === 'photo' || kind === 'waist' || kind === 'measure' || kind === 'photoset') origin = a;
  else if (kind === 'cook') origin = data.cookingEvents[taskId.slice(5)]?.date ?? null;
  else if (kind === 'shop') origin = data.shoppingEvents[taskId.slice(5)]?.date ?? null;
  else if (kind === 'custom') origin = data.customTasks[taskId.slice(7)]?.date ?? null;
  if (!origin) return null;
  return baseTasksForDate(data, origin).find((t) => t.id === taskId) ?? null;
}

/** Задачи дня с учётом переносов. */
export function tasksForDate(data: AppData, date: ISODate): DayTask[] {
  const out: DayTask[] = [];
  for (const t of baseTasksForDate(data, date)) {
    const mv = data.taskMoves[t.id];
    if (mv && mv.toDate !== date) continue;
    out.push(t);
  }
  for (const mv of Object.values(data.taskMoves)) {
    if (mv.toDate !== date || mv.fromDate === date) continue;
    const t = taskById(data, mv.taskId);
    if (t) out.push({ ...t, date, movedFrom: t.originDate });
  }
  return out.sort((a, b) => a.sortMin - b.sortMin);
}

/** Сырой статус задачи. Отсутствие записи — «запланировано», а не пропуск. */
export function statusOf(data: AppData, t: DayTask): TaskStatus | 'in_progress' {
  if (t.kind === 'training') {
    const log = data.trainingLogs[t.id];
    if (log) return log.status;
    return data.taskStatus[t.id]?.status ?? 'planned';
  }
  const rec = data.taskStatus[t.id]?.status;
  if (rec && rec !== 'planned') return rec;
  if (t.kind === 'weigh' && Object.values(data.weights).some((w) => w.date === t.date)) return 'done';
  if (t.kind === 'photo' && Object.values(data.photos).some((p) => p.date === t.date)) return 'done';
  // версия 3.0: замеры — талия (waist:…) или любой параметр в месячный день (measure:…)
  if (t.kind === 'measure') {
    const waistOnly = t.id.startsWith('waist:');
    if (Object.values(data.measurements).some((m) => m.date === t.date && (!waistOnly || (m.kind ?? 'waist') === 'waist'))) return 'done';
  }
  return 'planned';
}

/** Статус для отображения: прошедшие неотмеченные задачи — «не отмечено» (нейтрально), не «пропуск». */
export function displayStatus(data: AppData, t: DayTask, today: ISODate): DisplayStatus {
  const s = statusOf(data, t);
  if (s === 'done' || s === 'skipped' || s === 'in_progress') return s;
  if (t.postponed) return 'postponed';
  if (t.kind === 'training' && t.tripId) return 'rest'; // командировка — плановый отдых, не пропуск
  if (t.date < today) return 'unknown';
  return 'planned';
}

export interface DayProgress { done: number; total: number }

/** Прогресс дня: без необязательных и отложенных задач. */
export function dayProgress(data: AppData, date: ISODate): DayProgress {
  let done = 0, total = 0;
  for (const t of tasksForDate(data, date)) {
    if (t.optional || t.postponed) continue;
    total++;
    if (statusOf(data, t) === 'done') done++;
  }
  return { done, total };
}

export interface UpcomingEvent { date: ISODate; kind: 'cooking' | 'shopping' | 'weigh' | 'photo'; title: string; id: string }

/** Ближайшие события начиная с даты (учитывая переносы). */
export function upcoming(data: AppData, from: ISODate, days = 21, kinds: UpcomingEvent['kind'][] = ['cooking', 'shopping', 'weigh', 'photo']): UpcomingEvent[] {
  const out: UpcomingEvent[] = [];
  for (let i = 0; i <= days; i++) {
    const date = addDays(from, i);
    for (const t of tasksForDate(data, date)) {
      if (!(kinds as string[]).includes(t.kind)) continue;
      if (statusOf(data, t) === 'done') continue;
      out.push({ date, kind: t.kind as UpcomingEvent['kind'], title: t.subtitle ? `${t.title}: ${t.subtitle}` : t.title, id: t.id });
    }
  }
  return out;
}

export function hasPlan(data: AppData, date: ISODate): boolean {
  return !!data.planDays[date];
}

export function planRange(data: AppData): { from: ISODate; to: ISODate } | null {
  const ds = Object.keys(data.planDays).sort();
  if (!ds.length) return null;
  return { from: ds[0], to: ds[ds.length - 1] };
}
