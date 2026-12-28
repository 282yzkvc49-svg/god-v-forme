// Версия 3.0: замеры тела и аналитика веса.
// Только фактические измерения: пропущенные дни не заполняются, средние — по имеющимся точкам; при малом числе
// измерений — предупреждение, прогноз не строится. Рост веса после поездок может быть задержкой жидкости.
import type { AppData, MeasureKind, Measurement } from '../state/types';
import { addDays, diffDays, type ISODate } from '../lib/dates';
import { tripList } from './trips';

export interface MeasureInfo { kind: MeasureKind; label: string; short: string; how: string; paired?: MeasureKind }
export const MEASURES: MeasureInfo[] = [
  { kind: 'height', label: 'Рост', short: 'Рост', how: 'Без обуви, спиной к стене: пятки, ягодицы и лопатки касаются стены, взгляд прямо. Отметьте верх головы плоским предметом и измерьте от пола.' },
  { kind: 'neck', label: 'Обхват шеи', short: 'Шея', how: 'Сантиметровую ленту — горизонтально чуть ниже кадыка. Шея расслаблена, взгляд прямо, лента прилегает без сдавливания.' },
  { kind: 'shoulders', label: 'Обхват плечевого пояса', short: 'Плечи', how: 'По самой широкой части плеч (через дельтовидные мышцы), руки свободно опущены, лента горизонтально, на спокойном выдохе. Удобнее с помощником.' },
  { kind: 'chest', label: 'Обхват груди', short: 'Грудь', how: 'Горизонтально по самой выступающей части груди и под лопатками, руки опущены, на спокойном выдохе.' },
  { kind: 'waist', label: 'Обхват талии (на уровне пупка)', short: 'Талия', how: 'Утром, натощак, стоя. Лента горизонтально на уровне пупка, на спокойном выдохе, живот не втягивать, лента не сдавливает кожу.' },
  { kind: 'hips', label: 'Обхват бёдер (ягодиц)', short: 'Бёдра', how: 'Стопы вместе, лента горизонтально по самой выступающей части ягодиц.' },
  { kind: 'biceps_l', label: 'Обхват левого бицепса', short: 'Бицепс Л', how: 'Рука свободно опущена и расслаблена; лента по самой широкой части плеча (посередине между плечевым и локтевым суставом). Каждый раз одинаково — расслабленная рука.', paired: 'biceps_r' },
  { kind: 'biceps_r', label: 'Обхват правого бицепса', short: 'Бицепс П', how: 'Как левый: рука расслаблена, по самой широкой части плеча.', paired: 'biceps_l' },
  { kind: 'forearm_l', label: 'Обхват левого предплечья', short: 'Предпл. Л', how: 'Рука опущена и расслаблена, ладонь вперёд; лента по самой широкой части предплечья у локтя.', paired: 'forearm_r' },
  { kind: 'forearm_r', label: 'Обхват правого предплечья', short: 'Предпл. П', how: 'Как левое.', paired: 'forearm_l' },
  { kind: 'thigh_l', label: 'Обхват левого бедра', short: 'Бедро Л', how: 'Стоя, вес на обеих ногах; лента горизонтально по самой широкой части бедра, чуть ниже ягодичной складки.', paired: 'thigh_r' },
  { kind: 'thigh_r', label: 'Обхват правого бедра', short: 'Бедро П', how: 'Как левое.', paired: 'thigh_l' },
  { kind: 'calf_l', label: 'Обхват левой голени', short: 'Голень Л', how: 'Стоя, вес на обеих ногах; по самой широкой части икроножной мышцы.', paired: 'calf_r' },
  { kind: 'calf_r', label: 'Обхват правой голени', short: 'Голень П', how: 'Как левая.', paired: 'calf_l' },
];
export const MEASURE_LABEL: Record<MeasureKind, string> = Object.fromEntries(MEASURES.map((m) => [m.kind, m.label])) as Record<MeasureKind, string>;
export const WEIGH_HOW = 'Утром, натощак, после туалета, без одежды или в одной и той же лёгкой одежде, на одних и тех же весах на ровном полу.';

export function measureKindOf(m: Measurement): MeasureKind { return m.kind ?? 'waist'; }
export function measureValueOf(m: Measurement): number { return (m.value ?? m.waistCm ?? NaN) as number; }

export interface SeriesPoint { id: string; date: ISODate; value: number; note?: string | null }
/** Ряд значений параметра по датам (несколько в один день — последний введённый). */
export function measureSeries(data: AppData, kind: MeasureKind): SeriesPoint[] {
  const byDate = new Map<ISODate, SeriesPoint & { at: string }>();
  for (const m of Object.values(data.measurements)) {
    if (measureKindOf(m) !== kind) continue;
    const v = measureValueOf(m);
    if (!Number.isFinite(v)) continue;
    const at = m.updatedAt ?? m.createdAt;
    const cur = byDate.get(m.date);
    if (!cur || at > cur.at) byDate.set(m.date, { id: m.id, date: m.date, value: v, note: m.note ?? null, at });
  }
  return [...byDate.values()].sort((a, b) => a.date.localeCompare(b.date)).map(({ at: _a, ...p }) => p);
}

export interface MeasureStat { last: SeriesPoint | null; first: SeriesPoint | null; prev: SeriesPoint | null; deltaPrev: number | null; deltaFirst: number | null; count: number }
export function measureStat(points: SeriesPoint[]): MeasureStat {
  const n = points.length;
  const last = points[n - 1] ?? null, prev = points[n - 2] ?? null, first = points[0] ?? null;
  const r = (x: number) => Math.round(x * 10) / 10;
  return { last, first, prev, deltaPrev: last && prev ? r(last.value - prev.value) : null, deltaFirst: last && first && n > 1 ? r(last.value - first.value) : null, count: n };
}

/** Значение параметра на дату (последнее не позже даты, в пределах maxAgeDays). */
export function valueOn(points: { date: ISODate; value: number }[], date: ISODate, maxAgeDays = 14): { date: ISODate; value: number } | null {
  let best: { date: ISODate; value: number } | null = null;
  for (const p of points) if (p.date <= date && diffDays(date, p.date) <= maxAgeDays) best = p;
  return best;
}

// ------------------------------------------------------------------ вес

export interface WeightAnalytics {
  points: { date: ISODate; kg: number }[];
  last: { date: ISODate; kg: number } | null;
  avg7: number | null; avg14: number | null; avg30: number | null;
  /** Сколько измерений попало в окна 7/14/30 дней. */
  n7: number; n14: number; n30: number;
  /** Изменение средних: последние 7 дней к предыдущим 7, последние 30 к предыдущим 30 (по факту, без выдуманных точек). */
  weekChange: number | null; monthChange: number | null;
  trend: { date: ISODate; kg: number }[];
  /** Темп по тренду, кг/нед (минус — снижение). */
  ratePerWeek: number | null;
  goalPct: number | null;
  forecast: { date: ISODate; weeks: number } | null;
  warnings: string[];
  /** Измерения в первые 3 дня после возвращения из поездки — возможна временная задержка жидкости. */
  afterTrip: ISODate[];
}

const avg = (xs: number[]) => (xs.length ? Math.round((xs.reduce((s, x) => s + x, 0) / xs.length) * 10) / 10 : null);

export function weightAnalytics(data: AppData, today: ISODate): WeightAnalytics {
  const byDate = new Map<ISODate, { kg: number; at: string }>();
  for (const w of Object.values(data.weights)) {
    const cur = byDate.get(w.date);
    if (!cur || w.createdAt > cur.at) byDate.set(w.date, { kg: w.kg, at: w.createdAt });
  }
  const points = [...byDate.entries()].filter(([d]) => d <= today).sort(([a], [b]) => a.localeCompare(b)).map(([date, v]) => ({ date, kg: v.kg }));
  const inWin = (from: number, to: number) => points.filter((p) => { const k = diffDays(today, p.date); return k >= from && k < to; }).map((p) => p.kg);
  const w7 = inWin(0, 7), w14 = inWin(0, 14), w30 = inWin(0, 30), p7 = inWin(7, 14), p30 = inWin(30, 60);
  const a7 = avg(w7), a30 = avg(w30), b7 = avg(p7), b30 = avg(p30);
  // тренд: экспоненциальное сглаживание с учётом промежутков между измерениями (полупериод 7 дней)
  const trend: { date: ISODate; kg: number }[] = [];
  let tv: number | null = null, td: ISODate | null = null;
  for (const p of points) {
    if (tv == null || td == null) tv = p.kg;
    else { const k = 1 - Math.pow(0.5, diffDays(p.date, td) / 7); tv = tv + (p.kg - tv) * k; }
    td = p.date;
    trend.push({ date: p.date, kg: Math.round(tv * 10) / 10 });
  }
  const warnings: string[] = [];
  // темп: линейная регрессия по последним 28 дням (нужно ≥ 6 измерений за ≥ 14 дней)
  const recent = points.filter((p) => diffDays(today, p.date) < 28);
  let rate: number | null = null;
  if (recent.length >= 6 && diffDays(recent[recent.length - 1].date, recent[0].date) >= 14) {
    const x0 = recent[0].date;
    const xs = recent.map((p) => diffDays(p.date, x0)), ys = recent.map((p) => p.kg);
    const mx = xs.reduce((s, x) => s + x, 0) / xs.length, my = ys.reduce((s, y) => s + y, 0) / ys.length;
    const num = xs.reduce((s, x, i) => s + (x - mx) * (ys[i] - my), 0), den = xs.reduce((s, x) => s + (x - mx) ** 2, 0);
    if (den > 0) rate = Math.round((num / den) * 7 * 100) / 100;
  } else warnings.push('Для темпа и прогноза нужно хотя бы 6 взвешиваний за 2–4 недели.');
  if (w7.length < 2) warnings.push(`За последние 7 дней ${w7.length ? 'одно взвешивание' : 'нет взвешиваний'} — среднее за неделю неточное.`);
  const g = data.settings.goals;
  const cur = trend[trend.length - 1]?.kg ?? null;
  const goalPct = cur != null && g.startWeightKg !== g.targetWeightKg ? Math.max(0, Math.min(100, Math.round(((g.startWeightKg - cur) / (g.startWeightKg - g.targetWeightKg)) * 100))) : null;
  let forecast: WeightAnalytics['forecast'] = null;
  if (rate != null && cur != null && rate < -0.05 && cur > g.targetWeightKg) {
    const weeks = Math.ceil((cur - g.targetWeightKg) / -rate);
    if (weeks <= 260) forecast = { date: addDays(today, weeks * 7), weeks };
  } else if (rate != null && rate >= -0.05) warnings.push('Тренд за 4 недели не снижается — прогноз не строится.');
  // после поездок
  const afterTrip: ISODate[] = [];
  for (const p of points) for (const t of tripList(data)) { const k = diffDays(p.date, t.to); if (k >= 1 && k <= 3) { afterTrip.push(p.date); break; } }
  return {
    points, last: points[points.length - 1] ?? null, avg7: a7, avg14: avg(w14), avg30: a30, n7: w7.length, n14: w14.length, n30: w30.length,
    weekChange: a7 != null && b7 != null ? Math.round((a7 - b7) * 10) / 10 : null, monthChange: a30 != null && b30 != null ? Math.round((a30 - b30) * 10) / 10 : null,
    trend, ratePerWeek: rate, goalPct, forecast, warnings, afterTrip,
  };
}
