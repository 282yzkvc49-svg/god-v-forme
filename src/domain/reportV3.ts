// Версия 3.0: ежемесячный отчёт для ChatGPT. Данные разделены на четыре части:
//   facts    — введено пользователем (вес, замеры, подходы, самочувствие, отметки, покупки, готовка, поездки, болезни);
//   plan     — что запланировано (цели, ограничения, инвентарь, шаблоны, программы, меню, будущие поездки и события);
//   computed — посчитано приложением из фактов (средние, тренд, динамика весов и повторов, нагрузка на мышцы, КБЖУ);
//   missing  — чего нет в данных (не путать с «не выполнено»).
// В архиве: monthly_report.json, monthly_summary.md, manifest.json, plan_update_schema.json, plan_update_example.json,
// exercise_catalog.json, current_training_program.json, current_nutrition_plan.json, instructions_for_chatgpt.md, photos/ (по согласию).
import type { AppData, ExerciseDef, MeasureKind, PhotoMeta } from '../state/types';
import { MEAL_LABELS, MEAL_SLOTS, MUSCLE_LABELS, PAIN_AREA_LABELS, POSE_LABELS, RPE_LABELS } from '../state/types';
import { addDays, diffDays, fmtFull, fmtShort, range, type ISODate } from '../lib/dates';
import { fmtNum } from '../lib/util';
import { buildReport as buildReportV1, photoFileName, type ReportOptions } from './report';
import { trainingRows, type TrainingRow } from './stats';
import { MEASURES, measureKindOf, measureSeries, measureValueOf, weightAnalytics } from './body';
import { muscleStats } from './muscles';
import { dayPlanFact, actualNutrition, nutritionTargetsOf } from './nutrition3';
import { exerciseDefsOf, equipmentOf } from './exercises';
import { programList, sickList, templateIdsOf, templateName, adaptationOn } from './programs';
import { templateVersionFor, exerciseName, prescription } from './templates';
import { scheduledTraining } from './tasks';
import { recommend } from './progression';
import { priorityOf, progressionOf, recoveryOf, remindersOf } from './settings3';
import { tripList } from './trips';
import { LIB, weekList, weeklyOf } from './weekly';
import { libNutrition } from './recipeLib';
import { ADDONS, PRODUCTS } from './catalog';
import { EQUIP } from './recipeCheck';
import { PLAN_UPDATE_SCHEMA_VERSION_V2 } from './planSchema';
import { exampleStart } from './planExample';
import { relaxDatesBetween } from './trips';

export const REPORT_SCHEMA_VERSION_V3 = '2.0.0';
export const EXCLUDED_FOODS = ['мёд', 'дорада', 'сардины', 'скумбрия', 'алкоголь', 'кофе', 'энергетики', 'сладкие лимонады'];
export const NO_KITCHEN = ['духовка', 'мультиварка', 'пароварка', 'миксер', 'блендер'];

export const CHATGPT_PROMPT_V3 = `Проанализируй мой месячный отчёт из приложения «Мой год в форме» (архив ZIP). Сначала прочитай instructions_for_chatgpt.md — там описан формат всех файлов и правила.
Цель: снизить вес примерно до 82 кг, сохранить мышцы, укрепить плечи, спину, грудь и руки. Инвентарь — только из current_training_program.json (мини-степпер, гири, собственный вес).
1) Кратко оцени динамику веса (средние и тренд, а не отдельные взвешивания), замеры, выполнение тренировок по подходам, сложность, боль, нагрузку на группы мышц, питание (план и факт КБЖУ), сон и восстановление. Отдельно перечисли, каких данных не хватает (раздел missing) — не считай отсутствие отметки пропуском.
2) Командировки и болезнь — плановый отдых: не переносить тренировки и не удваивать нагрузку. Рост веса после поездок может быть водой и солью.
3) Предложи план на следующий период: упражнения, подходы, повторы, гири (только имеющиеся веса), темп, отдых, расписание; питание — без экстремальных диет, без исключённых продуктов и без техники, которой нет.
4) Подготовь файл plan_update.json строго по plan_update_schema.json (schema_version 2.0.0) — пример в plan_update_example.json. Не утверждай, что я выполнил то, чего нет в отчёте.`;

const r1 = (x: number | null | undefined) => (x == null ? null : Math.round(x * 10) / 10);

/** Справочник упражнений в формате схемы импорта (snake_case). */
export function exerciseCatalogJson(data: AppData) {
  const defs = Object.values(exerciseDefsOf(data)).sort((a, b) => a.id.localeCompare(b.id));
  const eq = equipmentOf(data);
  const have = new Set(['bodyweight', 'home_support', ...eq.items]);
  return {
    schema_version: REPORT_SCHEMA_VERSION_V3,
    note: 'Справочник упражнений приложения. id используются в plan_update.json. Архивные упражнения не назначайте. available=false — нет нужного инвентаря.',
    muscle_groups: MUSCLE_LABELS,
    exercises: defs.map((d: ExerciseDef) => ({
      id: d.id, name: d.name, category: d.category, primary_muscles: d.primary, secondary_muscles: d.secondary, equipment: d.equipment,
      start_position: d.start, steps: d.steps, breathing: d.breathing, mistakes: d.mistakes, precautions: d.precautions, easier: d.easier, easier_id: d.easierId ?? null,
      harder: d.harder, harder_id: d.harderId ?? null, per_side: d.perSide, measure: d.measure, rest_sec: d.restSec, level: d.level, min_kg_note: d.minKgNote ?? null,
      alternatives: d.alternatives ?? [], status: d.status ?? 'active', source: d.source ?? 'builtin', available: d.equipment.every((e) => have.has(e)),
    })),
  };
}

function itemJson(it: any) {
  return {
    exercise_id: it.exerciseId, name: exerciseName(it.exerciseId), sets: it.sets, reps: it.reps ?? null, seconds: it.seconds ?? null, minutes: it.minutes ?? null,
    per_side: it.perSide ?? null, weight_kg: it.kettlebellKg ?? (it.weightKg ? it.weightKg[0] : null), tempo: it.tempo ?? null, pause_top_sec: it.pauseTopSec ?? null,
    pause_bottom_sec: it.pauseBottomSec ?? null, rir: it.rir ?? null, rest_sec: it.restSec ?? null, easier: it.easier ?? null, alternative: it.alternative ?? null, note: it.note ?? null,
  };
}

/** Текущая программа тренировок: шаблоны (с будущими версиями), программы, расписание на 60 дней. */
export function trainingProgramJson(data: AppData, today: ISODate) {
  const ids = templateIdsOf(data, { archived: true });
  const templates = ids.map((id) => {
    const cur = templateVersionFor(data, id, today);
    const future = Object.values(data.templateVersions).filter((v) => v.templateId === id && v.effectiveFrom > today).sort((a, b) => a.effectiveFrom.localeCompare(b.effectiveFrom));
    const t = cur?.template;
    return {
      template_id: id, name: t?.name ?? templateName(data, id), template_type: t?.type ?? null, archived: !!t?.archived, effective_from: cur?.effectiveFrom === '1970-01-01' ? null : cur?.effectiveFrom ?? null,
      duration_min: t?.durationMin ?? null, rest_sec: t?.restSec ?? null, description: t?.description ?? '', items: (t?.items ?? []).map(itemJson),
      future_versions: future.map((v) => ({ effective_from: v.effectiveFrom, name: v.template.name, items: v.template.items.map(itemJson) })),
    };
  });
  const calendar = range(today, addDays(today, 59)).map((d) => {
    const s = scheduledTraining(data, d);
    return { date: d, template_id: s?.templateId ?? 'rest', name: s ? (s.templateId === 'rest' ? 'отдых' : s.label) : 'отдых', time: s?.time ?? null, reason: s?.reason ?? null, adaptation: !!adaptationOn(data, d) };
  });
  const eq = equipmentOf(data);
  return {
    schema_version: REPORT_SCHEMA_VERSION_V3,
    generated_for: today,
    equipment: { kettlebells_kg: eq.kettlebellsKg, items: eq.items, note: 'Других весов нет: следующая гиря — только из списка (например, 12 → 16 кг — это +33,3 %).' },
    base_schedule: { strength_weekdays: data.settings.training.strengthDays, stepper_weekdays: data.settings.training.cardioDays, training_start_date: data.settings.training.startDate, note: 'Действует, если на дату нет программы и тренировки на дату.' },
    templates,
    programs: programList(data, { archived: true }).map((p) => ({ id: p.id, name: p.name, from: p.from, to: p.to, schedule: p.schedule.map((s) => ({ weekday: s.weekday, template_id: s.templateId, time: s.time ?? null })), rotation: p.rotation, note: p.note ?? null, status: p.status, source: p.source })),
    trainings_on_dates: Object.values(data.trainingPlan ?? {}).filter((r) => r.date >= today).sort((a, b) => a.date.localeCompare(b.date)).map((r) => ({ date: r.date, template_id: r.templateId, time: r.time ?? null, source: r.source })),
    next_60_days: calendar,
    progression_rules: progressionOf(data.settings),
    recovery: recoveryOf(data.settings),
    adaptations: data.settings.adaptations ?? [],
    priority_muscles: priorityOf(data.settings),
  };
}

/** Текущий план питания: цели, недели меню, меню на 30 дней с КБЖУ, доступные рецепты, ингредиенты и добавки. */
export function nutritionPlanJson(data: AppData, today: ISODate) {
  const ws = weeklyOf(data);
  const t = nutritionTargetsOf(data);
  const days = range(today, addDays(today, 29)).map((d) => {
    const pd = data.planDays[d];
    const pf = dayPlanFact(data, d);
    return {
      date: d, relax_day: !!pd?.relax, trip: !!pd?.tripId,
      meals: pd?.mealCards && !pd.tripId ? Object.fromEntries(MEAL_SLOTS.map((s) => [s, pd.mealCards![s]?.cancelled ? null : pd.mealCards![s]?.title ?? null])) : pd?.meals ?? null,
      planned_kcal: pf.plan?.kcal ?? null, planned_protein_g: pf.plan?.p ?? null,
    };
  });
  const lastMenu = weekList(ws).flatMap((w) => Object.keys(w.meals)).sort().slice(-1)[0] ?? null;
  return {
    schema_version: REPORT_SCHEMA_VERSION_V3,
    generated_for: today,
    targets: { kcal: t.kcal, protein_g: t.proteinG, fat_g: t.fatG, carbs_g: t.carbsG, fiber_g: t.fiberG },
    constraints: { excluded_foods: EXCLUDED_FOODS, kitchen_available: EQUIP, kitchen_absent: NO_KITCHEN, note: 'Цены — ориентир; наличие в магазине и доставка не проверяются.' },
    weekly_cycle: ws ? { shop_weekday: ws.shopDay, cook_time: ws.cookTime, freezer_capacity_flat_bags: ws.freezer.capacity } : null,
    weeks: weekList(ws).filter((w) => (Object.keys(w.meals).sort().slice(-1)[0] ?? '') >= addDays(today, -7)).map((w) => ({
      id: w.id, title: w.title, status: w.status, source: w.source, cook_date: w.cookDate, shop_date: w.shopDate, stock_confirmed: !!w.stockConfirmedAt, from: Object.keys(w.meals).sort()[0] ?? null, to: Object.keys(w.meals).sort().slice(-1)[0] ?? null,
      cook: w.cook.map((c) => ({ recipe_id: c.r, title: LIB[c.r]?.title ?? c.r, servings: c.servings })),
    })),
    menu_free_from: lastMenu ? addDays(lastMenu, 1) : today,
    example_start_for_new_menu: exampleStart(data, today),
    next_30_days: days,
    relax_days: relaxDatesBetween(data.settings, today, addDays(today, 90)),
    trip_nutrition_guide: data.settings.tripNutritionGuide ?? null,
    recipes: Object.values(LIB).map((r) => { const n = libNutrition(r); return { id: r.id, kind: r.kind, title: r.title, servings: r.servings, fridge_days: r.storage.fridge_days, freeze: r.storage.freeze, kcal: Math.round(n.kcal), protein_g: Math.round(n.p), fat_g: Math.round(n.f), carbs_g: Math.round(n.c), equipment: r.equipment, own: r.tags.includes('свой рецепт') || r.tags.includes('из файла обновления') }; }),
    addons: ADDONS.map((a) => ({ id: a.id, title: a.title, slot: a.slot })),
    products: Object.values(PRODUCTS).filter((p) => !p.archived).map((p) => ({ id: p.id, name: p.name, unit: p.unit, kcal: p.nutr.kcal, protein_g: p.nutr.p, fat_g: p.nutr.f, carbs_g: p.nutr.c })),
  };
}

function workoutFacts(data: AppData, r: TrainingRow) {
  const log = data.trainingLogs[r.taskId];
  const items = log?.templateSnapshot?.items ?? [];
  return {
    planned_date: r.plannedDate, actual_date: r.actualDate, template_id: r.templateId, template_name: r.name, kind: r.kind, status: r.status,
    moved_to: r.movedTo, quick_check_without_sets: r.quick, feeling: r.feeling, note: r.note, stepper_minutes: r.stepperMinutes,
    exercises: r.status === 'done' || r.status === 'in_progress' ? r.exercises.map((e) => {
      const el = log?.exercises.find((x) => x.index === e.index);
      const it = items[e.index];
      return {
        exercise_id: e.variantId ?? e.exerciseId, planned_exercise_id: e.exerciseId, name: exerciseName(e.variantId ?? e.exerciseId),
        planned: { sets: e.plannedSets, reps: e.plannedReps, seconds: e.plannedSeconds, minutes: e.plannedMinutes, weight_kg: it?.kettlebellKg ?? (e.plannedWeightKg ? e.plannedWeightKg[0] : null), tempo: it?.tempo ?? null, rir: it?.rir ?? null },
        sets_done: e.setsDone,
        sets: (el?.setLogs ?? el?.sets.map((done, i) => ({ done, reps: el.reps?.[i] ?? null })) ?? []).map((s: any, i: number) => ({
          set: i + 1, done: !!s.done, reps: s.reps ?? null, seconds: s.seconds ?? null, kg: s.kg ?? (s.done && el?.weightKg != null ? el.weightKg : null),
          rir: s.rir ?? null, difficulty_1_5: s.rpe ?? null, difficulty: s.rpe ? RPE_LABELS[s.rpe] : null, pain: !!s.pain, pain_area: s.painArea ? PAIN_AREA_LABELS[s.painArea as keyof typeof PAIN_AREA_LABELS] : null, comment: s.comment ?? null,
        })),
        exercise_difficulty_1_5: el?.rpe ?? null, exercise_difficulty_legacy: e.difficulty, skipped: el?.skipped ?? null, skip_pain_area: el?.painArea ? PAIN_AREA_LABELS[el.painArea] : null, skip_note: el?.skipNote ?? null,
      };
    }) : [],
  };
}

export function buildMonthlyReport(data: AppData, o: ReportOptions & { photoConsent?: boolean }) {
  const { from, to, today } = o;
  const legacy = buildReportV1(data, o);
  const j1 = legacy.json as any;
  const rows = trainingRows(data, from, to, today);
  const inP = (d: ISODate) => d >= from && d <= to;
  // ---------------- факты
  const measurements = Object.values(data.measurements).filter((m) => inP(m.date)).sort((a, b) => a.date.localeCompare(b.date))
    .map((m) => ({ date: m.date, kind: measureKindOf(m), label: MEASURES.find((x) => x.kind === measureKindOf(m))?.label ?? measureKindOf(m), value_cm: measureValueOf(m), note: m.note ?? null }));
  const wellbeing = Object.values(data.wellbeing ?? {}).filter((w) => inP(w.date)).sort((a, b) => a.date.localeCompare(b.date)).map((w) => ({
    date: w.date, sleep_hours: w.sleepHours ?? null, sleep_quality_1_5: w.sleepQuality ?? null, energy_1_5: w.energy ?? null, fatigue_1_5: w.fatigue ?? null, appetite_1_5: w.appetite ?? null,
    stress_1_5: w.stress ?? null, muscle_soreness_1_5: w.soreness ?? null, feeling_unwell: !!w.sick, joint_pain: (w.pains ?? []).map((p) => ({ area: PAIN_AREA_LABELS[p.area], intensity_0_10: p.intensity, note: p.note ?? null })), comment: w.comment ?? null,
  }));
  const workouts = o.include.workouts ? rows.filter((r) => r.status !== 'planned').map((r) => workoutFacts(data, r)) : [];
  const painFromSets = workouts.flatMap((w) => w.exercises.flatMap((e: any) => [...e.sets.filter((s: any) => s.pain).map((s: any) => ({ date: w.actual_date ?? w.planned_date, source: 'подход', exercise: e.name, area: s.pain_area, comment: s.comment })), ...(e.skipped === 'pain' ? [{ date: w.actual_date ?? w.planned_date, source: 'упражнение пропущено', exercise: e.name, area: e.skip_pain_area, comment: e.skip_note }] : [])]));
  const subs: any[] = [];
  for (const d of range(from, to)) for (const s of MEAL_SLOTS) {
    const rec = data.taskStatus[`meal:${d}:${s}`];
    if (!rec?.actual) continue;
    const n = actualNutrition(rec.actual);
    subs.push({ date: d, slot: MEAL_LABELS[s], planned: data.planDays[d]?.meals?.[s] ?? null, ate_instead: rec.actual.title, recipe_id: rec.actual.recipeId ?? null, portions: rec.actual.portions ?? null, kcal: n ? Math.round(n.kcal) : null, protein_g: n ? Math.round(n.p) : null, fat_g: n ? Math.round(n.f) : null, carbs_g: n ? Math.round(n.c) : null });
  }
  const moves = Object.values(data.taskMoves).filter((m) => inP(m.fromDate) || inP(m.toDate)).map((m) => ({ task: m.taskId, kind: m.kind, from: m.fromDate, to: m.toDate }));
  const sick = sickList(data).filter((s) => s.from <= to && (s.to == null || s.to >= from)).map((s) => ({ from: s.from, to: s.to, note: s.note ?? null }));
  const photosAll = Object.values(data.photos).filter((p) => inP(p.date)).sort((a, b) => a.date.localeCompare(b.date));
  const included = new Set(o.photos.map((p) => p.id));
  // ---------------- посчитано
  const wa = weightAnalytics(data, to < today ? to : today);
  const measureChanges = MEASURES.map((m) => {
    const s = measureSeries(data, m.kind).filter((p) => p.date <= to);
    const inPer = s.filter((p) => p.date >= from);
    const before = s.filter((p) => p.date < from).slice(-1)[0] ?? null;
    if (!inPer.length && !before) return null;
    const last = inPer.slice(-1)[0] ?? null;
    const first = before ?? inPer[0] ?? null;
    return { kind: m.kind, label: m.label, first: first ? { date: first.date, value_cm: first.value } : null, last: last ? { date: last.date, value_cm: last.value } : null, change_cm: first && last && first !== last ? r1(last.value - first.value) : null };
  }).filter(Boolean);
  const dyn: Record<string, { date: ISODate; sets_done: number; reps: (number | null)[]; max_kg: number | null; max_difficulty_1_5: number | null }[]> = {};
  const rpeDist: Record<string, number> = { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 };
  for (const w of workouts) for (const e of w.exercises as any[]) {
    if (!e.sets_done) continue;
    const kgs = e.sets.map((s: any) => s.kg).filter((x: any) => x != null);
    const rp = e.sets.map((s: any) => s.difficulty_1_5).filter((x: any) => x != null);
    for (const x of rp) rpeDist[x]++;
    (dyn[e.exercise_id] ??= []).push({ date: w.actual_date ?? w.planned_date, sets_done: e.sets_done, reps: e.sets.filter((s: any) => s.done).map((s: any) => s.reps ?? s.seconds), max_kg: kgs.length ? Math.max(...kgs) : null, max_difficulty_1_5: rp.length ? Math.max(...rp) : e.exercise_difficulty_1_5 });
  }
  const muscle = muscleStats(data, from, to < today ? to : today, today).map((s) => ({ group: s.group, name: MUSCLE_LABELS[s.group], priority: s.priority, trainings: s.trainings, quick_trainings_without_sets: s.quickTrainings, direct_sets: s.directSets, indirect_sets: s.indirectSets, planned_direct_sets: s.plannedDirect, planned_indirect_sets: s.plannedIndirect, percent_of_plan: s.pct, last_date: s.lastDate }));
  const kbju = range(from, to < today ? to : today).map((d) => dayPlanFact(data, d)).filter((x) => x.plan).map((x) => ({ date: x.date, plan: x.plan, fact_marked_only: x.marked.length ? x.fact : null, marked: x.marked.length, unmarked: x.unmarked.length, replaced: x.replaced.map((r) => r.title), skipped: x.skipped.length }));
  const avg = (xs: (number | null | undefined)[]) => { const a = xs.filter((x): x is number => typeof x === 'number'); return a.length ? r1(a.reduce((s, x) => s + x, 0) / a.length) : null; };
  const recs: any[] = [];
  for (const id of templateIdsOf(data, { date: today })) {
    const t = templateVersionFor(data, id, today)?.template;
    for (const it of t?.items ?? []) { const r = recommend(data, it, today); if (r) recs.push({ template: t!.name, exercise_id: it.exerciseId, now: prescription(it), suggestion: r.title, explanation: r.text, would_change: r.patch }); }
  }
  // ---------------- нет данных
  const missing: string[] = [...j1.observations];
  if (!measurements.length) missing.push('Замеров тела за период нет (кроме веса).');
  if (!wellbeing.length) missing.push('Дневник самочувствия за период не заполнялся — сон и восстановление неизвестны.');
  const setsWithDetail = workouts.reduce((s, w) => s + w.exercises.reduce((a: number, e: any) => a + e.sets.filter((x: any) => x.difficulty_1_5 != null || x.kg != null || x.rir != null).length, 0), 0);
  if (workouts.length && !setsWithDetail) missing.push('Подробности по подходам (вес, RIR, сложность 1–5) не вводились — рекомендации по нагрузке будут осторожными.');
  if (!photosAll.length) missing.push('Фото за период нет.');
  else if (!included.size) missing.push(`Фото за период есть (${photosAll.length}), но в отчёт не включены — по выбору пользователя.`);
  if (wa.warnings.length) missing.push(...wa.warnings.map((w) => `Вес: ${w}`));
  const tripsAll = tripList(data);

  const json = {
    schema_version: REPORT_SCHEMA_VERSION_V3,
    report_type: 'monthly_review',
    app: { name: 'Мой год в форме', version: o.appVersion },
    generated_at: o.generatedAt,
    period: { from, to, days: range(from, to).length, today },
    how_to_read: {
      facts: 'Введено пользователем. Только это можно считать выполненным.',
      plan: 'Запланировано (цели, шаблоны, программы, меню). Не означает выполнение.',
      computed: 'Посчитано приложением из фактов.',
      missing: 'Чего нет в данных. Отсутствие отметки — не пропуск и не выполнение.',
      files: { exercise_catalog: 'exercise_catalog.json', training: 'current_training_program.json', nutrition: 'current_nutrition_plan.json', schema: 'plan_update_schema.json', example: 'plan_update_example.json', instructions: 'instructions_for_chatgpt.md' },
    },
    facts: {
      weights: o.include.weights ? j1.weights : [],
      body_measurements: measurements,
      photos: photosAll.map((p) => ({ date: p.date, pose: p.pose ? POSE_LABELS[p.pose] : null, included: included.has(p.id), file: included.has(p.id) ? photoFileName(p) : null })),
      workouts,
      wellbeing,
      pain_reports: [...painFromSets, ...wellbeing.flatMap((w) => w.joint_pain.map((p) => ({ date: w.date, source: 'дневник', exercise: null, area: p.area, intensity_0_10: p.intensity_0_10, comment: p.note })))],
      nutrition_days: o.include.nutrition ? j1.nutrition_days : [],
      meal_substitutions: o.include.nutrition ? subs : [],
      cooking_and_shopping: j1.cooking_and_shopping,
      trips: j1.trips,
      sick_periods: sick,
      moved_tasks: moves,
      day_notes: o.include.notes ? j1.day_notes : [],
    },
    plan: {
      profile: { ...(data.settings.profile ?? {}), note: 'Возраст и рост — со слов пользователя.' },
      goals: { start_weight_kg: data.settings.goals.startWeightKg, target_weight_kg: data.settings.goals.targetWeightKg, kcal_reference: data.settings.goals.kcalReference, ...(data.settings.goalExtra ?? {}) },
      nutrition_targets: nutritionTargetsOf(data),
      constraints: { excluded_foods: EXCLUDED_FOODS, kitchen_absent: NO_KITCHEN, training: ['без работы до отказа', 'без задержки дыхания', 'при боли — упражнение пропускается, нагрузка не повышается', 'гири — только имеющиеся веса'] },
      equipment: equipmentOf(data),
      priority_muscles: priorityOf(data.settings).map((g) => MUSCLE_LABELS[g]),
      training: 'см. current_training_program.json',
      nutrition: 'см. current_nutrition_plan.json',
      reminders: remindersOf(data.settings),
      future_trips: tripsAll.filter((t) => t.to >= today).map((t) => ({ city: t.city, from: t.from, to: t.to })),
      upcoming_events: [
        ...Object.values(data.cookingEvents).filter((e) => e.date >= today && e.date <= addDays(today, 30)).map((e) => ({ date: e.date, type: 'готовка', title: e.title })),
        ...Object.values(data.shoppingEvents).filter((e) => e.date >= today && e.date <= addDays(today, 30)).map((e) => ({ date: e.date, type: 'закупка', title: e.title })),
        ...weekList(weeklyOf(data)).filter((w) => (w.cookDate ?? '') >= today).map((w) => ({ date: w.cookDate!, type: 'готовка недели', title: w.title })),
      ].sort((a, b) => a.date.localeCompare(b.date)),
    },
    computed: {
      weight: o.include.weights ? { average_7d: wa.avg7, average_14d: wa.avg14, average_30d: wa.avg30, measurements_7d: wa.n7, measurements_30d: wa.n30, week_change_kg: wa.weekChange, month_change_kg: wa.monthChange, trend_rate_kg_per_week: wa.ratePerWeek, goal_progress_percent: wa.goalPct, forecast: wa.forecast, after_trip_weigh_ins: wa.afterTrip, period_summary: j1.weight_summary } : null,
      measurement_changes: measureChanges,
      workout_summary: j1.workout_summary,
      exercise_dynamics: dyn,
      difficulty_distribution_1_5: rpeDist,
      muscle_load: muscle,
      nutrition_adherence: j1.nutrition_adherence,
      kbju_plan_vs_fact: o.include.nutrition ? kbju : [],
      sleep_and_recovery: { days_with_entries: wellbeing.length, avg_sleep_hours: avg(wellbeing.map((w) => w.sleep_hours)), avg_sleep_quality: avg(wellbeing.map((w) => w.sleep_quality_1_5)), avg_energy: avg(wellbeing.map((w) => w.energy_1_5)), avg_fatigue: avg(wellbeing.map((w) => w.fatigue_1_5)), avg_stress: avg(wellbeing.map((w) => w.stress_1_5)), days_unwell: wellbeing.filter((w) => w.feeling_unwell).length, sick_days: sick.reduce((n, s) => n + range(s.from > from ? s.from : from, s.to == null || s.to > to ? to : s.to).length, 0) },
      app_suggestions_not_applied: recs,
    },
    missing,
    notes_for_chatgpt: o.notes.trim(),
    plan_update: { schema_version: PLAN_UPDATE_SCHEMA_VERSION_V2, schema_file: 'plan_update_schema.json', example_file: 'plan_update_example.json', instructions_file: 'instructions_for_chatgpt.md', legacy_1_0_0_accepted: true },
  };
  const md = buildSummaryMd(data, o, json, legacy.md);
  return { json, md };
}

function buildSummaryMd(data: AppData, o: ReportOptions, j: any, legacyMd: string): string {
  const L: string[] = [];
  // основа — прежний отчёт без устаревшей схемы 1.0.0 в конце
  const cut = legacyMd.indexOf('## Схема plan_update.json');
  L.push((cut > 0 ? legacyMd.slice(0, cut) : legacyMd).replace(/## Запрос[\s\S]*$/, '').trimEnd());
  L.push('');
  L.push('## Как читать отчёт (версия 3.0)');
  L.push('- **facts** — введено пользователем; **plan** — запланировано; **computed** — посчитано приложением; **missing** — чего нет в данных.');
  L.push('- Отсутствие отметки — не пропуск. Командировки и болезнь — плановый отдых.');
  L.push('');
  L.push('## Замеры тела');
  if (!j.computed.measurement_changes.length) L.push('Замеров нет.');
  for (const m of j.computed.measurement_changes) L.push(`- ${m.label}: ${m.last ? `${fmtNum(m.last.value_cm)} см (${fmtShort(m.last.date)})` : '—'}${m.change_cm != null ? `, изменение ${m.change_cm > 0 ? '+' : ''}${fmtNum(m.change_cm)} см с ${fmtShort(m.first.date)}` : ''}`);
  const w = j.computed.weight;
  if (w) {
    L.push('');
    L.push('## Вес: средние и тренд');
    L.push(`Среднее 7 дн.: ${w.average_7d ?? 'нет данных'}; 14 дн.: ${w.average_14d ?? 'нет данных'}; 30 дн.: ${w.average_30d ?? 'нет данных'}. Темп по тренду: ${w.trend_rate_kg_per_week ?? 'нет данных'} кг/нед. Путь к цели: ${w.goal_progress_percent ?? '—'} %.${w.forecast ? ` Прогноз (продолжение темпа): ${fmtFull(w.forecast.date)}.` : ''}`);
  }
  L.push('');
  L.push('## Подходы по упражнениям');
  const dyn = j.computed.exercise_dynamics as Record<string, any[]>;
  if (!Object.keys(dyn).length) L.push('Отмеченных подходов нет.');
  for (const [id, xs] of Object.entries(dyn)) L.push(`- ${exerciseName(id)} (\`${id}\`): ${xs.map((x) => `${fmtShort(x.date)} ${x.sets_done} подх.${x.reps.some((r: any) => r != null) ? ` [${x.reps.map((r: any) => r ?? '?').join('/')}]` : ''}${x.max_kg != null ? `, ${fmtNum(x.max_kg)} кг` : ''}${x.max_difficulty_1_5 ? `, сложность ${x.max_difficulty_1_5}/5` : ''}`).join('; ')}`);
  if (j.facts.pain_reports.length) {
    L.push('');
    L.push('## Боль и дискомфорт');
    for (const p of j.facts.pain_reports) L.push(`- ${fmtShort(p.date)}: ${p.area ?? 'место не указано'}${p.intensity_0_10 != null ? ` ${p.intensity_0_10}/10` : ''} (${p.source}${p.exercise ? `: ${p.exercise}` : ''})${p.comment ? ` — ${p.comment}` : ''}`);
  }
  L.push('');
  L.push('## Нагрузка на группы мышц (прямые / косвенные подходы, план прямых)');
  for (const m of j.computed.muscle_load) if (m.direct_sets || m.indirect_sets || m.planned_direct_sets) L.push(`- ${m.name}${m.priority ? ' ★' : ''}: ${m.direct_sets} / ${m.indirect_sets}, план ${m.planned_direct_sets}${m.percent_of_plan != null ? ` (${m.percent_of_plan} %)` : ''}`);
  const sr = j.computed.sleep_and_recovery;
  L.push('');
  L.push('## Сон и восстановление');
  L.push(sr.days_with_entries ? `Записей: ${sr.days_with_entries}. Сон в среднем ${sr.avg_sleep_hours ?? '—'} ч, качество ${sr.avg_sleep_quality ?? '—'}/5, энергия ${sr.avg_energy ?? '—'}/5, усталость ${sr.avg_fatigue ?? '—'}/5, стресс ${sr.avg_stress ?? '—'}/5. Дней «нездоровится»: ${sr.days_unwell}. Дней болезни (пауза): ${sr.sick_days}.` : 'Дневник не заполнялся.');
  if (j.computed.kbju_plan_vs_fact.length) {
    L.push('');
    L.push('## КБЖУ: план и факт (факт — только по отмеченным приёмам)');
    L.push('| Дата | План ккал/Б | Факт ккал/Б | Без отметки | Заменено |');
    L.push('|---|---|---|---|---|');
    for (const k of j.computed.kbju_plan_vs_fact) L.push(`| ${fmtShort(k.date)} | ${k.plan.kcal}/${k.plan.p} | ${k.fact_marked_only ? `${k.fact_marked_only.kcal}/${k.fact_marked_only.p}` : '—'} | ${k.unmarked} | ${k.replaced.join(', ') || '—'} |`);
  }
  if (j.facts.meal_substitutions.length) {
    L.push('');
    L.push('## Замены блюд («съел другое»)');
    for (const s of j.facts.meal_substitutions) L.push(`- ${fmtShort(s.date)} ${s.slot}: вместо «${s.planned ?? '—'}» — ${s.ate_instead}${s.kcal != null ? ` (≈${s.kcal} ккал)` : ''}`);
  }
  if (j.facts.sick_periods.length) { L.push(''); L.push('## Болезнь'); for (const s of j.facts.sick_periods) L.push(`- ${fmtShort(s.from)} — ${s.to ? fmtShort(s.to) : 'продолжается'}${s.note ? `: ${s.note}` : ''}`); }
  if (j.plan.future_trips.length) { L.push(''); L.push('## Будущие командировки'); for (const t of j.plan.future_trips) L.push(`- ${t.city}: ${fmtShort(t.from)}–${fmtShort(t.to)}`); }
  if (j.computed.app_suggestions_not_applied.length) {
    L.push('');
    L.push('## Предложения приложения по нагрузке (не применены)');
    for (const r of j.computed.app_suggestions_not_applied) L.push(`- ${r.template}, ${exerciseName(r.exercise_id)} (${r.now}): ${r.suggestion}`);
  }
  L.push('');
  L.push('## Чего нет в данных');
  for (const m of j.missing) L.push(`- ${m}`);
  if (j.notes_for_chatgpt) { L.push(''); L.push('## Комментарий пользователя'); L.push(j.notes_for_chatgpt); }
  L.push('');
  L.push('## Запрос');
  L.push(CHATGPT_PROMPT_V3);
  L.push('');
  L.push('Формат файла plan_update.json (версия 2.0.0) — в instructions_for_chatgpt.md, plan_update_schema.json и plan_update_example.json этого архива. Прежний формат 1.0.0 приложение тоже принимает.');
  void data; void diffDays; void o;
  return L.join('\n');
}

export type { PhotoMeta, MeasureKind };
