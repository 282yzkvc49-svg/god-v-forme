// Версия 3.0: переход данных (v11) без потери и справочник упражнений.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { applyOps, dataMigrationOps, dataToStores, storesToData, DATA_VERSION } from '../src/state/model';
import type { AppData } from '../src/state/types';
import { BUILTIN_EXERCISES, EXERCISES, exerciseDef, syncExercises, nextKettlebell, missingEquipment, equipmentOf } from '../src/domain/exercises';

const J = (x: unknown) => JSON.stringify(x);
export function deviceData(): AppData {
  const raw = JSON.parse(readFileSync(new URL('./fixtures/state_1.7.0_r1_2211.json', import.meta.url), 'utf8'));
  const stores: Record<string, any[]> = {};
  for (const [k, v] of Object.entries(raw)) stores[k] = k === 'settings' || k === 'meta' ? [v] : Object.values(v as object);
  const d = storesToData(stores as any);
  d.ready = true;
  return d;
}
/** База устройства, как она будет на 2.0 к моменту обновления: + талия, вес, тренировка на дату из импорта. */
export function v2Data(): AppData {
  let d = deviceData();
  d = applyOps(d, dataMigrationOps(d, '2026-11-23', '2026-11-23T08:00:00.000Z', '1.9.1'));
  // версия 2.0 (до перехода на 3.0): переход 24.11 выполняется кодом этой сборки, затем версия данных — 10
  const v10 = dataMigrationOps(d, '2026-11-24', '2026-11-24T09:00:00.000Z', '2.0.0').filter((o) => o.store !== 'meta' && !(o.store === 'backups' && String((o as any).put?.id).startsWith('v3-')));
  d = applyOps(d, v10);
  d = applyOps(d, [{ store: 'meta', put: { ...d.meta!, dataVersion: 10 } }]);
  d = applyOps(d, [
    { store: 'measurements', put: { id: 'm1', date: '2026-12-01', waistCm: 104.5, createdAt: '2026-12-01T06:00:00.000Z' } },
    { store: 'weights', put: { id: 'w-dec', date: '2026-12-26', kg: 101.8, note: null, createdAt: '2026-12-26T06:00:00.000Z' } },
    { store: 'planDays', put: { ...d.planDays['2027-01-05'], training: { templateId: 'strength_b', label: 'Силовая Б', time: '19:00' }, source: 'import', patchId: 'p-old' } },
  ]);
  // в 2.0 сюда уже писались только данные 2.0 — проверяем, что 3.0 ничего не теряет
  for (const k of ['exercises', 'programs', 'trainingPlan', 'wellbeing', 'sickPeriods', 'customRecipes', 'customProducts'] as const) assert.equal(Object.keys(d[k]).length, 0);
  return d;
}

test('переход 2.0 → 3.0: копия всех данных до изменений, история и свои настройки не меняются', () => {
  const d = v2Data();
  const ops = dataMigrationOps(d, '2026-12-28', '2026-12-28T10:00:00.000Z', '3.0.0');
  const after = applyOps(d, ops);
  assert.equal(after.meta!.dataVersion, DATA_VERSION);
  assert.equal(DATA_VERSION, 11);
  // копия до изменений
  const b = Object.values(after.backups).find((x) => x.id.startsWith('v3-'))!;
  assert.ok(b, 'внутренняя копия v3-…');
  const back = storesToData(b.stores);
  for (const s of ['planDays', 'trainingLogs', 'weights', 'photos', 'measurements', 'taskStatus', 'trips', 'stock', 'shoppingChecks', 'cookingEvents'] as const) {
    assert.equal(J(back[s]), J(d[s]), `в копии ${s} — как до перехода`);
  }
  assert.equal(J(back.settings.weekly), J(d.settings.weekly), 'в копии — недели 2.0');
  // история не меняется
  for (const s of ['planDays', 'trainingLogs', 'weights', 'photos', 'taskStatus', 'trips', 'stock', 'shoppingChecks', 'cookingEvents', 'shoppingEvents', 'readyFood', 'dayNotes', 'templateVersions', 'patches'] as const) {
    assert.equal(J(after[s]), J(d[s]), `${s} без изменений`);
  }
  // свои настройки на месте
  for (const k of ['goals', 'weighIn', 'photo', 'theme', 'mealTimes', 'training', 'weekly', 'relaxOverrides', 'restDefaultSec', 'recipePrefs'] as const) {
    assert.equal(J(after.settings[k]), J(d.settings[k]), `настройка ${k}`);
  }
  // новое: замеры, тренировки на даты, значения по умолчанию
  assert.deepEqual({ kind: after.measurements.m1.kind, value: after.measurements.m1.value, date: after.measurements.m1.date }, { kind: 'waist', value: 104.5, date: '2026-12-01' });
  assert.equal(after.trainingPlan['2027-01-05']?.templateId, 'strength_b', 'тренировка на дату из прежнего импорта — в отдельном хранилище');
  assert.deepEqual(after.settings.equipment, { kettlebellsKg: [12, 16], items: ['kettlebell', 'stepper', 'bodyweight', 'home_support'] });
  assert.ok(after.settings.reminders!.weigh.weekdays.length >= 3, 'взвешивание 3 раза в неделю');
  assert.equal(after.settings.reportIncludePhotos, false, 'фото в отчёте — только по выбору');
  // повторный запуск ничего не меняет
  assert.equal(dataMigrationOps(after, '2026-12-29', '2026-12-29T10:00:00.000Z', '3.0.0').length, 0);
  // восстановление копии, сделанной после перехода, — переход не повторяется
  const restored = storesToData(dataToStores(after) as any);
  restored.backups = after.backups;
  restored.meta = { ...after.meta!, dataVersion: 10 };
  const again = dataMigrationOps(restored, '2026-12-30', '2026-12-30T10:00:00.000Z', '3.0.0');
  assert.ok(!again.some((o) => o.store === 'backups'), 'вторая копия перехода не создаётся');
});

test('справочник упражнений: 13 прежних + 20 новых, у каждого полная инструкция; свои добавляются без изменения кода', () => {
  assert.equal(BUILTIN_EXERCISES.length, 33);
  const required = ['kb_curl_two_hand', 'close_push_up', 'prone_t_raise', 'prone_y_raise', 'prone_w_raise', 'iso_lateral_raise', 'iso_curl', 'kb_press_one_arm',
    'kb_suitcase_carry', 'dead_bug', 'bird_dog', 'reverse_crunch', 'kb_glute_bridge', 'air_squat', 'calf_raise', 'wall_push_up', 'knee_push_up', 'scapular_push_up',
    'kb_row_upper', 'kb_suitcase_hold'];
  for (const id of required) {
    const e = exerciseDef(id)!;
    assert.ok(e, id);
    assert.ok(e.name && e.start && e.steps.length >= 3 && e.breathing && e.mistakes.length >= 2 && e.precautions.length >= 1 && e.easier && e.harder, `${id}: полная инструкция`);
    assert.ok(e.primary.length >= 1 && e.measure.length >= 1 && e.level >= 1, `${id}: мышцы, нагрузка, сложность`);
    for (const ref of [e.easierId, e.harderId, ...(e.alternatives ?? [])]) if (ref) assert.ok(exerciseDef(ref), `${id}: ссылка ${ref}`);
    assert.deepEqual(missingEquipment(e, equipmentOf({ settings: { equipment: null } as any })), [], `${id}: инвентарь есть`);
  }
  // прежние тексты техники не изменились
  const seed = JSON.parse(readFileSync(new URL('../src/data/initial_seed.json', import.meta.url), 'utf8'));
  for (const e of seed.exercise_library) assert.deepEqual(EXERCISES[e.id].steps, e.steps, `${e.id}: шаги как были`);
  // своё упражнение
  syncExercises({ my_ex: { ...exerciseDef('air_squat')!, id: 'my_ex', name: 'Моё упражнение', source: 'user' } });
  assert.equal(EXERCISES.my_ex.name, 'Моё упражнение');
  syncExercises(null);
  assert.ok(!EXERCISES.my_ex);
  // гири — только существующие
  assert.equal(nextKettlebell(12, { kettlebellsKg: [12, 16] }), 16);
  assert.equal(nextKettlebell(16, { kettlebellsKg: [12, 16] }), null);
});
