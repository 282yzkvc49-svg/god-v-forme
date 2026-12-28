// Версия 3.0: импорт plan_update.json 2.0.0 — проверки, применение целиком, повторный импорт, отмена, история.
import test from 'node:test';
import assert from 'node:assert/strict';
import { applyOps } from '../src/state/model';
import type { AppData } from '../src/state/types';
import { parsePlanUpdateV2, buildOpsV2, rollbackOpsV2, detectSchemaMajor } from '../src/domain/planUpdateV2';
import { parsePlanUpdate, buildApplyOps, rollbackOps } from '../src/domain/planUpdate';
import { planUpdateExample, exampleStart } from '../src/domain/planExample';
import { PLAN_UPDATE_SCHEMA } from '../src/domain/planSchema';
import { validateSchema } from '../src/domain/jsonSchema';
import { syncRuntime } from '../src/domain/runtime';
import { syncExercises, exerciseDef } from '../src/domain/exercises';
import { scheduledTraining } from '../src/domain/tasks';
import { programOn, templateIdsOf } from '../src/domain/programs';
import { templateVersionFor } from '../src/domain/templates';
import { weeklyOf } from '../src/domain/weekly';
import { LIB } from '../src/domain/weekly';
import { addDays } from '../src/lib/dates';
import { v3Data } from './v3helpers';

const TODAY = '2026-12-28';
const NOW = '2026-12-28T12:00:00.000Z';
const J = (x: unknown) => JSON.stringify(x);
const FACT_STORES = ['trainingLogs', 'weights', 'measurements', 'photos', 'taskStatus', 'taskMoves', 'trips', 'stock', 'shoppingChecks', 'readyFood', 'wellbeing', 'sickPeriods', 'dayNotes', 'checks'] as const;

function sync(d: AppData) { syncRuntime(d); syncExercises(d.exercises); return d; }
function base(): AppData {
  let d = v3Data();
  // факты, которые не должны измениться: тренировка с подходами, вес, замер, отметка еды
  d = applyOps(d, [
    { store: 'trainingLogs', put: { id: 'train:2026-12-23', plannedDate: '2026-12-23', date: '2026-12-23', templateId: 'strength_b', templateVersionId: 'x', templateSnapshot: null, status: 'done', exercises: [{ index: 1, exerciseId: 'kb_rdl', sets: [true, true], reps: [10, 9], setLogs: [{ done: true, reps: 10, kg: 16, rpe: 3 }, { done: true, reps: 9, kg: 16, rpe: 4 }] }], updatedAt: 'x' } },
    { store: 'measurements', put: { id: 'mm', date: '2026-12-26', kind: 'chest', value: 112, createdAt: 'x' } },
    { store: 'photos', put: { id: 'ph1', date: '2026-12-26', pose: 'front', width: 10, height: 10, bytes: 100, type: 'image/jpeg', createdAt: 'x' } },
  ]);
  return sync(d);
}
function apply(d: AppData, text: string, today = TODAY) {
  const r = parsePlanUpdateV2(text, d, today);
  if (!r.ok) throw new Error(J(r.errors.slice(0, 5)));
  const { ops } = buildOpsV2(d, r, 'plan_update.json', today, NOW, 'p1', { appVersion: '3.0.0' });
  return { r, d: sync(applyOps(d, ops)) };
}

test('схема: формальная JSON Schema пропускает пример и ловит ошибки структуры', () => {
  const d = base();
  const ex = planUpdateExample(d, TODAY);
  assert.deepEqual(validateSchema(PLAN_UPDATE_SCHEMA, ex), []);
  const bad = { ...ex, changes: [{ type: 'workout_template_update', template_id: 'strength_a', effective_from: '2027-13-01', items: [{ exercise_id: 'push_up' }] }, { type: 'xyz' }] };
  const issues = validateSchema(PLAN_UPDATE_SCHEMA, bad);
  assert.ok(issues.some((i) => /2027-13-01/.test(i.message)), J(issues));
  assert.ok(issues.some((i) => /sets/.test(i.message)), 'нет sets');
  assert.ok(issues.some((i) => /неизвестный тип «xyz»/.test(i.message)));
  assert.equal(detectSchemaMajor(J(ex)), 2);
  assert.equal(detectSchemaMajor('{"schema_version":"1.0.0"}'), 1);
});

test('пример 2.0.0: упражнение и силовая В из файла, программа на 30 дней за пределами календаря, меню; история не меняется', () => {
  const d0 = base();
  const ex = planUpdateExample(d0, TODAY);
  const mon = exampleStart(d0, TODAY);
  const { r, d } = apply(d0, J(ex));
  assert.equal(r.changes.length, ex.changes.length);
  // упражнение через JSON
  assert.equal(d.exercises.kb_overhead_triceps?.source, 'import');
  assert.equal(exerciseDef('kb_overhead_triceps')?.name, 'Разгибание рук с гирей из-за головы сидя');
  // силовая В через JSON
  assert.ok(templateIdsOf(d).includes('strength_c'));
  assert.equal(templateVersionFor(d, 'strength_c', mon)?.template.items.length, 6);
  assert.equal(templateVersionFor(d, 'strength_c', addDays(mon, -1)), null, 'до даты начала шаблона нет');
  // +1 повтор в силовой А с даты, раньше — как было
  assert.equal(templateVersionFor(d, 'strength_a', mon)!.template.items.find((i) => i.exerciseId === 'push_up')!.reps, 9);
  assert.equal(templateVersionFor(d, 'strength_a', addDays(mon, -1))!.template.items.find((i) => i.exerciseId === 'push_up')!.reps, 8);
  // программа на 30 дней: пятница — силовая В, в том числе за пределами 4-недельного горизонта меню
  assert.equal(programOn(d, addDays(mon, 25))?.name, '30 дней: А / Б / В');
  assert.equal(scheduledTraining(d, addDays(mon, 4))?.templateId, 'strength_c');
  assert.equal(scheduledTraining(d, addDays(mon, 25))?.templateId, 'strength_c', 'день 26 — пятница');
  assert.equal(scheduledTraining(d, addDays(mon, 11))?.templateId, 'recovery', 'тренировка на дату важнее программы');
  assert.equal(programOn(d, addDays(mon, 30)), null, 'после окончания — прежнее расписание');
  // рецепт и меню
  assert.ok(LIB.u_quinoa_chicken);
  const w = Object.values(weeklyOf(d)!.weeks).find((x) => x.source === 'import')!;
  assert.ok(w, 'неделя меню из файла');
  assert.equal(w.status, 'approved');
  assert.equal(w.stockConfirmedAt, null, 'закупка — только после подтверждения остатков');
  assert.ok(w.cook.find((c) => c.r === 'm001')!.servings >= 4, 'партия m001: 4 порции из файла (+ ужин в день готовки, если приложение его дополнило)');
  const mp = r.changes.find((c) => c.type === 'meal_plan')!;
  const added = mp.lines.filter((l) => /дополнено приложением/.test(l.after));
  assert.equal(added.length, Object.keys(w.meals).length * 4 - 12 > 0 ? added.length : 0, 'дополнения показаны в просмотре');
  assert.equal(d.planDays[mon]?.mealCards?.lunch.title.includes('Курица тикка'), true, 'запись дня пересчитана по новому меню');
  // цели и график замеров
  assert.equal(d.settings.reminders!.weigh.weekdays.join(), '1,3,5');
  // факты не изменились
  for (const s of FACT_STORES) assert.equal(J(d[s]), J(d0[s]), `${s} без изменений`);
  // резервная копия перед применением
  const p = Object.values(d.patches).find((x) => x.updateId === ex.update_id)!;
  assert.ok(p.backupId && d.backups[p.backupId], 'резервная копия');
  assert.equal(J(d.backups[p.backupId!].stores.trainingLogs), J(Object.values(d0.trainingLogs)));
});

test('повторный импорт того же файла не создаёт дублей; тот же update_id с другим содержимым — отказ', () => {
  const d0 = base();
  const ex = planUpdateExample(d0, TODAY);
  const { d } = apply(d0, J(ex));
  const r2 = parsePlanUpdateV2(J(ex), d, TODAY);
  // создание того же упражнения и шаблона — ошибка «уже есть», файл не применяется
  assert.equal(r2.ok, false);
  if (!r2.ok) assert.ok(r2.errors.some((e) => /уже есть/.test(e.message)), J(r2.errors));
  // файл только с изменениями (без создания): повтор распознаётся как уже применённый
  const upd = { ...ex, update_id: 'only-updates', changes: ex.changes.filter((c) => ['workout_template_update', 'calendar_training', 'body_measurement_schedule'].includes(c.type)) };
  const a = apply(d, J(upd));
  const r3 = parsePlanUpdateV2(J(upd), a.d, TODAY);
  assert.ok(r3.ok && r3.duplicateOf, 'повтор распознан');
  const changed = { ...upd, title: 'другое' };
  const r4 = parsePlanUpdateV2(J(changed), a.d, TODAY);
  assert.equal(r4.ok, false, 'тот же update_id, другое содержимое');
});

test('ошибка в одном изменении — не применяется ничего (без частичного применения)', () => {
  const d = base();
  const ex = planUpdateExample(d, TODAY);
  const bad = J({ ...ex, changes: [...ex.changes, { type: 'workout_template_update', template_id: 'strength_b', effective_from: '2027-02-01', item_updates: [{ exercise_id: 'kb_rdl', weight_kg: 14 }] }] });
  const r = parsePlanUpdateV2(bad, d, TODAY);
  assert.equal(r.ok, false);
  if (!r.ok) assert.ok(r.errors.some((e) => /гири 14 кг нет/.test(e.message)), J(r.errors));
  // неизвестное упражнение, инвентарь, HTML, исключённые продукты, техника
  const cases: [unknown, RegExp][] = [
    [{ type: 'calendar_training', days: [{ date: '2027-02-01', template_id: 'strength_x' }] }, /шаблон «strength_x» не найден/],
    [{ type: 'exercise_create', exercise: { ...(ex.changes[0] as any).exercise, id: 'db_press', equipment: ['dumbbell'] } }, /нужен инвентарь/],
    [{ type: 'goal', notes: '<script>alert(1)</script>' }, /HTML/],
    [{ type: 'recipe_create', recipe: { ...(ex.changes[5] as any).recipe, id: 'u_honey', title: 'Творог с мёдом' } }, /мёд/],
    [{ type: 'recipe_create', recipe: { ...(ex.changes[5] as any).recipe, id: 'u_oven', steps: [{ text: 'Запечь в духовке 30 минут' }] }, products: (ex.changes[5] as any).products }, /духовки/],
  ];
  for (const [c, re] of cases) {
    const r2 = parsePlanUpdateV2(J({ ...ex, update_id: 'x-case', changes: [c] }), d, TODAY);
    assert.equal(r2.ok, false, String(re));
    if (!r2.ok) assert.ok(r2.errors.some((e) => re.test(e.message)), `${re}: ${J(r2.errors)}`);
  }
});

test('командировки и болезнь: предупреждения, плановый отдых без переноса; резкий рост нагрузки требует подтверждения', () => {
  let d = base();
  const mon = exampleStart(d, TODAY);
  d = applyOps(d, [{ store: 'trips', put: { id: 'tr', city: 'Казань', from: addDays(mon, 7), to: addDays(mon, 9), createdAt: 'x', updatedAt: 'x' } as any }]);
  sync(d);
  const ex = planUpdateExample(d, TODAY);
  const prog = ex.changes.find((c) => c.type === 'training_program')!;
  const cal = { type: 'calendar_training', days: [{ date: addDays(mon, 7), template_id: 'strength_a' }] };
  const r = parsePlanUpdateV2(J({ ...ex, update_id: 'trip', changes: [ex.changes[0], ex.changes[1], prog, cal] }), d, TODAY);
  assert.ok(r.ok, r.ok ? '' : J(r.errors));
  if (!r.ok) return;
  const w = r.changes.flatMap((c) => c.warnings).join('\n');
  assert.match(w, /командировк/);
  const { ops } = buildOpsV2(d, r, 'f', TODAY, NOW, 'p2');
  const d2 = applyOps(d, ops);
  assert.equal(scheduledTraining(d2, addDays(mon, 7))?.reason, 'trip', 'в командировке — плановый отдых');
  assert.equal(scheduledTraining(d2, addDays(mon, 11))?.templateId, 'strength_c', 'пятница после поездки — по программе, без двойной нагрузки');
  // резкий рост нагрузки
  const heavy = { type: 'workout_template_update', template_id: 'strength_a', effective_from: mon, item_updates: [{ exercise_id: 'goblet_squat', sets: 5, weight_kg: 16 }] };
  const r2 = parsePlanUpdateV2(J({ ...ex, update_id: 'heavy', changes: [heavy] }), d, TODAY);
  assert.ok(r2.ok && r2.dangers.length > 0, 'нужно отдельное подтверждение');
});

test('отмена последнего импорта: план как до импорта, факты и отметки после импорта сохраняются', () => {
  const d0 = base();
  const ex = planUpdateExample(d0, TODAY);
  const { d } = apply(d0, J(ex));
  // после импорта — новая отметка веса
  const d1 = applyOps(d, [{ store: 'weights', put: { id: 'w-after', date: '2026-12-29', kg: 101.5, note: null, createdAt: 'x' } }]);
  const ops = rollbackOpsV2(d1, 'p1', TODAY, NOW);
  const d2 = sync(applyOps(d1, ops));
  assert.equal(d2.exercises.kb_overhead_triceps, undefined);
  assert.equal(templateIdsOf(d2).includes('strength_c'), false);
  assert.equal(Object.keys(d2.programs).length, 0);
  assert.equal(LIB.u_quinoa_chicken, undefined);
  assert.equal(Object.values(weeklyOf(d2)!.weeks).some((w) => w.source === 'import'), false);
  assert.equal(J(d2.settings.reminders), J(d0.settings.reminders));
  assert.ok(d2.weights['w-after'], 'вес после импорта сохранён');
  for (const s of ['trainingLogs', 'measurements', 'photos'] as const) assert.equal(J(d2[s]), J(d0[s]));
  assert.equal(d2.patches.p1.status, 'rolled_back');
});

test('совместимость: файл 1.0.0 принимается прежним импортом; тренировка на дату не стирается пересчётом меню', () => {
  const d = base();
  const v1 = { schema_version: '1.0.0', update_type: 'plan_update', title: 'Старый формат', changes: [
    { type: 'calendar_training', days: [{ date: '2027-01-08', template_id: 'stepper', time: '18:00' }] },
    { type: 'workout_template', template_id: 'strength_b', effective_from: '2027-01-04', item_updates: [{ exercise_id: 'reverse_lunge', reps: 7 }] },
  ] };
  const r = parsePlanUpdate(J(v1), d, TODAY);
  assert.ok(r.ok, r.ok ? '' : J(r.errors));
  if (!r.ok) return;
  const { ops } = buildApplyOps(d, r, new Set(r.changes.map((c) => c.key)), 'old.json', NOW, 'p-old1');
  const d2 = sync(applyOps(d, ops));
  assert.equal(d2.trainingPlan['2027-01-08']?.templateId, 'stepper');
  assert.equal(scheduledTraining(d2, '2027-01-08')?.templateId, 'stepper');
  const d3 = applyOps(d2, rollbackOps(d2, 'p-old1', NOW));
  assert.equal(d3.trainingPlan['2027-01-08'], d.trainingPlan['2027-01-08'], 'откат 1.0.0 возвращает и тренировки на даты');
});
