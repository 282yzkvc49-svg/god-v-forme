// Версия 3.0: рекомендации по нагрузке. Ничего не меняется само — только предложение, которое пользователь подтверждает.
// Правила: один параметр за раз; при боли — без повышения; после долгого перерыва — адаптационный период; гири — только
// имеющиеся (12 → 16 кг — это +33,3 %, промежуточных 13–15 кг нет); быстрая отметка без подходов не считается «легко».
import type { AppData, ExerciseLog, TemplateItem, TrainingLog } from '../state/types';
import { diffDays, type ISODate } from '../lib/dates';
import { exerciseDef, equipmentOf, nextKettlebell } from './exercises';
import { progressionOf } from './settings3';
import { breakBefore } from './programs';

export type RecKind = 'reps' | 'hold' | 'minutes' | 'tempo' | 'pause' | 'set' | 'harder' | 'kg' | 'keep' | 'ease';
export interface Recommendation {
  exerciseId: string;
  kind: RecKind;
  title: string;
  text: string;
  /** Изменение пункта шаблона (один параметр). null — только совет, без изменения программы. */
  patch: Partial<TemplateItem> | null;
  basedOn: { date: ISODate; summary: string }[];
}

interface Session { date: ISODate; done: boolean; rpe: number | null; pain: boolean; reps: number[]; kg: number | null; summary: string; quick: boolean }

const DIFF_RPE: Record<string, number> = { easy: 2, ok: 3, hard: 4 };

function sessionOf(log: TrainingLog, el: ExerciseLog, it: TemplateItem): Session {
  const sl = el.setLogs ?? [];
  const rpes = sl.map((x) => x.rpe).filter((x): x is number => typeof x === 'number');
  const rpe = rpes.length ? Math.max(...rpes) : el.rpe ?? (el.difficulty ? DIFF_RPE[el.difficulty] : null);
  const pain = el.skipped === 'pain' || sl.some((x) => !!x.pain);
  const reps = (sl.length ? sl.map((x) => x.reps ?? x.seconds ?? null) : el.reps ?? []).filter((x): x is number => typeof x === 'number');
  const kg = sl.find((x) => x.kg != null)?.kg ?? el.weightKg ?? null;
  const done = !el.skipped && el.sets.length > 0 && el.sets.every(Boolean);
  const parts = [`${el.sets.filter(Boolean).length}/${el.sets.length} подх.`, reps.length ? `факт ${reps.join('/')}` : null, kg != null ? `${kg} кг` : null, rpe != null ? `сложность ${rpe}/5` : null, pain ? 'боль' : null, el.skipped ? 'пропущено' : null];
  void it;
  return { date: log.date, done, rpe, pain, reps, kg, summary: parts.filter(Boolean).join(', '), quick: !!log.quick };
}

/** Последние сессии упражнения (новые первыми), только с фактическими отметками подходов. */
export function exerciseHistory(data: AppData, exerciseId: string, before: ISODate, limit = 6): Session[] {
  const out: Session[] = [];
  const logs = Object.values(data.trainingLogs).filter((l) => (l.status === 'done' || l.status === 'in_progress') && l.date < before).sort((a, b) => b.date.localeCompare(a.date));
  for (const l of logs) {
    const items = l.templateSnapshot?.items ?? [];
    for (const el of l.exercises) {
      const id = el.variantId ?? items[el.index]?.exerciseId ?? el.exerciseId;
      if (id !== exerciseId) continue;
      const s = sessionOf(l, el, items[el.index]);
      if (s.quick && !el.sets.some(Boolean)) continue; // быстрая отметка без подходов — нет фактических данных
      out.push(s);
      break;
    }
    if (out.length >= limit) break;
  }
  return out;
}

export function recommend(data: AppData, item: TemplateItem, date: ISODate): Recommendation | null {
  const def = exerciseDef(item.exerciseId);
  if (!def || def.category === 'recovery') return null;
  const st = progressionOf(data.settings);
  const hist = exerciseHistory(data, item.exerciseId, date);
  const basedOn = hist.slice(0, st.easyStreak + 1).map((h) => ({ date: h.date, summary: h.summary }));
  const base = { exerciseId: item.exerciseId, basedOn };
  if (!hist.length) return null;
  // боль — без повышения
  if (hist.slice(0, 2).some((h) => h.pain)) {
    return { ...base, kind: 'ease', title: 'Нагрузку не повышать', patch: null,
      text: `Недавно отмечена боль или дискомфорт. Сохраните прежнюю нагрузку или выберите облегчённый вариант${def.easier ? `: ${def.easier.toLowerCase()}` : ''}. При повторении боли упражнение лучше пропустить.` };
  }
  // долгий перерыв — адаптация, без повышения
  const br = breakBefore(data, date);
  if (br && br.days >= st.breakDays) {
    return { ...base, kind: 'keep', title: 'После перерыва — без повышения', patch: null,
      text: `Перерыв ${br.days} дн.${br.reason === 'trip' ? ' (командировка)' : br.reason === 'sick' ? ' (болезнь)' : ''}. Первую неделю — прежняя или облегчённая нагрузка; можно включить адаптационную неделю в разделе «Тренировки».` };
  }
  const last = hist[0];
  if (!last.done || (last.rpe != null && last.rpe >= 5)) {
    return { ...base, kind: 'keep', title: 'Оставить как есть', patch: null,
      text: last.done ? 'В прошлый раз — предельная нагрузка. Повторите ту же нагрузку, без форсирования.' : 'В прошлый раз выполнены не все подходы. Повторите ту же нагрузку.' };
  }
  const streak = hist.slice(0, st.easyStreak);
  const easy = streak.length >= st.easyStreak && streak.every((h) => h.done && h.rpe != null && h.rpe <= 2);
  if (!easy) return null;
  const n = st.easyStreak;
  const why = `${n} ${n === 1 ? 'тренировка' : 'тренировки'} подряд — легко, все подходы выполнены, без боли.`;
  // кардио на время
  if (item.minutes != null || def.measure.includes('minutes')) {
    const m = Array.isArray(item.minutes) ? item.minutes[1] : item.minutes ?? 0;
    if (m >= 40) return null;
    return { ...base, kind: 'minutes', title: '+2 минуты', text: `${why} Можно добавить 2 минуты.`, patch: { minutes: m + 2 } };
  }
  // удержания на время
  if (item.seconds != null) {
    if (item.seconds < 60) return { ...base, kind: 'hold', title: `+${st.holdStepSec} сек удержания`, text: `${why} Предлагается удерживать на ${st.holdStepSec} секунд дольше.`, patch: { seconds: item.seconds + st.holdStepSec } };
    if (item.sets < st.maxSets) return { ...base, kind: 'set', title: '+1 подход', text: `${why} Время удержания уже 60 секунд — вместо него можно добавить один подход.`, patch: { sets: item.sets + 1 } };
    return def.harderId ? { ...base, kind: 'harder', title: 'Более сложная вариация', text: `${why} ${def.harder}`, patch: { exerciseId: def.harderId } } : null;
  }
  const reps = item.reps ?? 0;
  const eq = equipmentOf(data);
  const kg = item.kettlebellKg ?? (item.weightKg ? item.weightKg[0] : null);
  // фактические повторы ниже плановых — сначала добрать повторы
  if (last.reps.length && Math.min(...last.reps) < reps) return null;
  if (reps < st.repsBeforeKgUp) {
    return { ...base, kind: 'reps', title: `+${st.repStep} повтор`, text: `${why} Предлагается добавить ${st.repStep} ${st.repStep === 1 ? 'повтор' : 'повтора'} в подходе (${reps} → ${reps + st.repStep}).`, patch: { reps: reps + st.repStep } };
  }
  // с гирей: следующая реальная гиря (только из имеющихся)
  if (kg != null && def.measure.includes('kg')) {
    const nk = nextKettlebell(kg, eq);
    if (nk != null) {
      const pct = Math.round(((nk - kg) / kg) * 1000) / 10;
      return { ...base, kind: 'kg', title: `Гиря ${nk} кг`, patch: { kettlebellKg: nk, weightKg: [nk, nk], reps: 8 },
        text: `${why} Можно перейти с ${kg} на ${nk} кг — это +${String(pct).replace('.', ',')} % веса, большой шаг. Повторы снижаются до 8; при нарушении техники — вернуться к ${kg} кг. Промежуточных гирь нет.` };
    }
  }
  // без следующей гири или с собственным весом: темп → пауза → подход → вариация
  if (!item.tempo) return { ...base, kind: 'tempo', title: 'Медленнее опускание', text: `${why} Предлагается медленное опускание за 3 секунды (темп 3-0-1-0).`, patch: { tempo: '3-0-1-0' } };
  if (!item.pauseBottomSec && !item.pauseTopSec) return { ...base, kind: 'pause', title: 'Пауза 2 секунды', text: `${why} Предлагается пауза 2 секунды в нижней точке.`, patch: { pauseBottomSec: 2 } };
  if (item.sets < st.maxSets) return { ...base, kind: 'set', title: '+1 подход', text: `${why} Предлагается добавить один подход (${item.sets} → ${item.sets + 1}).`, patch: { sets: item.sets + 1 } };
  if (def.harderId) return { ...base, kind: 'harder', title: 'Более сложная вариация', text: `${why} ${def.harder}`, patch: { exerciseId: def.harderId } };
  return null;
}

/** Сколько дней назад было последнее выполнение упражнения (для «Мышечного баланса» и подсказок). */
export function daysSince(data: AppData, exerciseId: string, today: ISODate): number | null {
  const h = exerciseHistory(data, exerciseId, today, 1)[0];
  return h ? diffDays(today, h.date) : null;
}
