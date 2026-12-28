// Версия 3.0: отчёт за месяц — факты, план, расчёты и пробелы; архив для ChatGPT самодостаточен.
import test from 'node:test';
import assert from 'node:assert/strict';
import JSZip from 'jszip';
import { applyOps } from '../src/state/model';
import { buildMonthlyReport } from '../src/domain/reportV3';
import { buildReportZip } from '../src/domain/zipfiles';
import { parsePlanUpdateV2 } from '../src/domain/planUpdateV2';
import { validateSchema } from '../src/domain/jsonSchema';
import { syncRuntime } from '../src/domain/runtime';
import { v3Data } from './v3helpers';

const NOW = '2026-12-28T12:00:00.000Z';
const opts = (over: any = {}) => ({ from: '2026-12-01', to: '2026-12-31', today: '2026-12-28', photos: [], notes: 'неделю болел', include: { weights: true, workouts: true, nutrition: true, notes: true }, appVersion: '3.0.0', generatedAt: NOW, ...over });

function data() {
  let d = v3Data();
  const date = Object.keys(d.planDays).filter((x) => x >= '2026-12-20' && x < '2026-12-28' && d.planDays[x].mealCards && !d.planDays[x].tripId && !d.planDays[x].relax).sort()[0];
  d = applyOps(d, [
    { store: 'trainingLogs', put: { id: 'train:2026-12-21', plannedDate: '2026-12-21', date: '2026-12-21', templateId: 'strength_a', templateVersionId: 'x', status: 'done',
      templateSnapshot: { id: 'strength_a', name: 'Силовая А', type: 'strength', durationMin: null, restSec: null, description: '', items: [{ exerciseId: 'kb_row', sets: 2, reps: 8, kettlebellKg: 12, weightKg: [12, 12] }, { exerciseId: 'push_up', sets: 2, reps: 8 }] },
      exercises: [
        { index: 0, exerciseId: 'kb_row', sets: [true, true], reps: [8, 8], setLogs: [{ done: true, reps: 8, kg: 12, rir: 3, rpe: 2 }, { done: true, reps: 8, kg: 12, rir: 2, rpe: 3, comment: 'ровно' }] },
        { index: 1, exerciseId: 'push_up', sets: [true, false], reps: [8, null], skipped: 'pain', painArea: 'shoulders', setLogs: [{ done: true, reps: 8, rpe: 4, pain: true, painArea: 'shoulders' }, { done: false }] },
      ], updatedAt: NOW } },
    { store: 'measurements', put: { id: 'c1', date: '2026-12-01', kind: 'chest', value: 112, createdAt: NOW } },
    { store: 'measurements', put: { id: 'c2', date: '2026-12-27', kind: 'chest', value: 111, createdAt: NOW } },
    { store: 'wellbeing', put: { date: '2026-12-22', sleepHours: 6.5, sleepQuality: 3, energy: 2, pains: [{ area: 'knees', intensity: 3 }], comment: 'устал', updatedAt: NOW } },
    { store: 'sickPeriods', put: { id: 's1', from: '2026-12-10', to: '2026-12-14', note: null, createdAt: NOW, updatedAt: NOW } },
    { store: 'taskStatus', put: { taskId: `meal:${date}:lunch`, date, kind: 'meal', status: 'skipped', actual: { title: 'Суп в кафе', kcal: 450, p: 20, f: 15, c: 50 }, updatedAt: NOW } },
    { store: 'photos', put: { id: 'ph', date: '2026-12-26', pose: 'side_left', width: 10, height: 10, bytes: 3, type: 'image/jpeg', createdAt: NOW } },
  ]);
  syncRuntime(d);
  return { d, date };
}

test('отчёт 3.0: факты по подходам, боль, самочувствие, замеры, болезнь, замены блюд; план, расчёты, пробелы', () => {
  const { d, date } = data();
  const { json, md } = buildMonthlyReport(d, opts());
  const w = json.facts.workouts.find((x: any) => x.planned_date === '2026-12-21')!;
  const row = w.exercises.find((e: any) => e.exercise_id === 'kb_row')!;
  assert.deepEqual(row.sets.map((s: any) => [s.reps, s.kg, s.rir, s.difficulty_1_5]), [[8, 12, 3, 2], [8, 12, 2, 3]]);
  const pu = w.exercises.find((e: any) => e.exercise_id === 'push_up')!;
  assert.equal(pu.skipped, 'pain');
  assert.equal(pu.sets[1].reps, null, 'не записанное — null, а не план');
  assert.ok(json.facts.pain_reports.some((p: any) => p.area === 'Плечи'));
  assert.ok(json.facts.pain_reports.some((p: any) => p.area === 'Колени' && p.intensity_0_10 === 3));
  assert.equal(json.facts.wellbeing[0].sleep_hours, 6.5);
  assert.deepEqual((json.computed.measurement_changes as any[]).find((m: any) => m.kind === 'chest').change_cm, -1);
  assert.equal(json.facts.sick_periods.length, 1);
  assert.equal(json.computed.sleep_and_recovery.sick_days, 5);
  assert.deepEqual(json.facts.meal_substitutions.map((s: any) => [s.date, s.ate_instead, s.kcal]), [[date, 'Суп в кафе', 450]]);
  assert.ok(json.computed.muscle_load.find((m: any) => m.group === 'lats')!.direct_sets >= 2);
  assert.equal(json.computed.difficulty_distribution_1_5[2], 1);
  assert.ok(json.plan.constraints.excluded_foods.includes('мёд'));
  assert.ok(json.missing.length > 0);
  assert.equal(json.facts.photos[0].included, false);
  assert.match(md, /Боль и дискомфорт/);
  assert.match(md, /Чего нет в данных/);
});

test('архив самодостаточен: пример из архива проходит схему и проверку приложения на тех же данных; фото — только с согласия', async () => {
  const { d } = data();
  const z0 = await buildReportZip(d, opts(), async () => new Blob([new Uint8Array([1])]));
  const z = await JSZip.loadAsync(z0.bytes);
  const schema = JSON.parse(await z.file('plan_update_schema.json')!.async('string'));
  const example = JSON.parse(await z.file('plan_update_example.json')!.async('string'));
  assert.deepEqual(validateSchema(schema, example), []);
  const r = parsePlanUpdateV2(JSON.stringify(example), d, '2026-12-28');
  assert.ok(r.ok, r.ok ? '' : JSON.stringify(r.errors.slice(0, 5)));
  const cat = JSON.parse(await z.file('exercise_catalog.json')!.async('string'));
  assert.equal(cat.exercises.length, 33);
  const tr = JSON.parse(await z.file('current_training_program.json')!.async('string'));
  assert.deepEqual(tr.equipment.kettlebells_kg, [12, 16]);
  assert.equal(tr.next_60_days.length, 60);
  assert.equal(tr.next_60_days.find((x: any) => x.date === '2026-12-28')?.reason ?? null, null);
  const nu = JSON.parse(await z.file('current_nutrition_plan.json')!.async('string'));
  assert.ok(nu.recipes.length >= 300 && nu.products.length > 50);
  assert.ok(!Object.keys(z.files).some((f) => f.startsWith('photos/')));
  const withPh = await buildReportZip(d, opts({ photos: [d.photos.ph] }), async () => new Blob([new Uint8Array([1])]));
  const z2 = await JSZip.loadAsync(withPh.bytes);
  assert.ok(Object.keys(z2.files).some((f) => f.startsWith('photos/2026-12-26_side_left')));
  const man = JSON.parse(await z2.file('manifest.json')!.async('string'));
  assert.equal(man.photos_included, true);
});
