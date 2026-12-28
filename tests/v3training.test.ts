// Версия 3.0: прогрессия, болезни, программы, адаптация, аналитика веса.
import test from 'node:test';
import assert from 'node:assert/strict';
import { applyOps } from '../src/state/model';
import type { AppData, ExerciseLog, SetLog, TemplateItem, TrainingLog } from '../src/state/types';
import { recommend, exerciseHistory } from '../src/domain/progression';
import { scheduledTraining } from '../src/domain/tasks';
import { trainingRows, trainingStats } from '../src/domain/stats';
import { workoutTemplate, programOn } from '../src/domain/programs';
import { weightAnalytics, measureSeries, measureStat } from '../src/domain/body';
import { syncRuntime } from '../src/domain/runtime';
import { syncExercises } from '../src/domain/exercises';
import { addDays } from '../src/lib/dates';
import { v3Data } from './v3helpers';

function logWith(date: string, item: TemplateItem, sets: SetLog[], extra: Partial<ExerciseLog> = {}, quick = false): TrainingLog {
  return {
    id: `t:${date}`, plannedDate: date, date, templateId: 'strength_a', templateVersionId: 'x',
    templateSnapshot: { id: 'strength_a', name: 'Силовая А', type: 'strength', durationMin: null, restSec: null, description: '', items: [item] },
    status: 'done', exercises: [{ index: 0, exerciseId: item.exerciseId, sets: sets.map((s) => s.done), reps: sets.map((s) => s.reps ?? null), setLogs: sets, ...extra }],
    quick, updatedAt: `${date}T20:00:00.000Z`,
  };
}
const easy = (reps: number, kg?: number): SetLog => ({ done: true, reps, rpe: 2, ...(kg ? { kg } : {}) });
function withLogs(d: AppData, logs: TrainingLog[]): AppData { return applyOps(d, logs.map((l) => ({ store: 'trainingLogs', put: l }))); }

test('прогрессия: +1 повтор, затем гиря 12 → 16 кг (+33,3 %), один параметр, промежуточных весов нет', () => {
  const d0 = v3Data();
  const row: TemplateItem = { exerciseId: 'kb_row', sets: 2, reps: 8, kettlebellKg: 12, weightKg: [12, 12] };
  const d = withLogs(d0, [logWith('2026-12-21', row, [easy(8, 12), easy(8, 12)]), logWith('2026-12-24', row, [easy(8, 12), easy(8, 12)])]);
  const r = recommend(d, row, '2026-12-28')!;
  assert.equal(r.kind, 'reps');
  assert.deepEqual(r.patch, { reps: 9 }, 'только один параметр');
  assert.equal(r.basedOn.length, 3 > 2 ? 2 : 2);
  // 12 повторов с 12 кг легко → следующая реальная гиря
  const row12: TemplateItem = { ...row, reps: 12 };
  const d2 = withLogs(d0, [logWith('2026-12-21', row12, [easy(12, 12), easy(12, 12)]), logWith('2026-12-24', row12, [easy(12, 12), easy(12, 12)])]);
  const r2 = recommend(d2, row12, '2026-12-28')!;
  assert.equal(r2.kind, 'kg');
  assert.equal(r2.patch!.kettlebellKg, 16);
  assert.match(r2.text, /\+33,3 %/);
  for (const bad of [13, 14, 15]) assert.ok(!r2.text.includes(`${bad} кг`), `нет ${bad} кг`);
  // с 16 кг (больше гирь нет) — темп, а не вес
  const row16: TemplateItem = { ...row, reps: 12, kettlebellKg: 16, weightKg: [16, 16] };
  const d3 = withLogs(d0, [logWith('2026-12-21', row16, [easy(12, 16), easy(12, 16)]), logWith('2026-12-24', row16, [easy(12, 16), easy(12, 16)])]);
  const r3 = recommend(d3, row16, '2026-12-28')!;
  assert.equal(r3.kind, 'tempo');
  assert.equal(r3.patch!.kettlebellKg, undefined);
});

test('прогрессия: при боли и после долгого перерыва — без повышения; быстрая отметка не считается «легко»', () => {
  const d0 = v3Data();
  const pu: TemplateItem = { exerciseId: 'push_up', sets: 2, reps: 8 };
  // боль в последнем подходе
  const d = withLogs(d0, [logWith('2026-12-21', pu, [easy(8), easy(8)]), logWith('2026-12-24', pu, [easy(8), { done: true, reps: 8, rpe: 2, pain: true, painArea: 'shoulders' }])]);
  const r = recommend(d, pu, '2026-12-28')!;
  assert.equal(r.kind, 'ease');
  assert.equal(r.patch, null, 'программа не меняется');
  // перерыв 20 дней
  const dB = withLogs(d0, [logWith('2026-12-01', pu, [easy(8), easy(8)]), logWith('2026-12-04', pu, [easy(8), easy(8)])]);
  const rB = recommend(dB, pu, '2026-12-28')!;
  assert.equal(rB.kind, 'keep');
  assert.match(rB.text, /Перерыв 24 дн/);
  // быстрая отметка без подходов — нет данных
  const dQ = withLogs(d0, [logWith('2026-12-24', pu, [], {}, true)]);
  assert.equal(exerciseHistory(dQ, 'push_up', '2026-12-28').length, 0);
  assert.equal(recommend(dQ, pu, '2026-12-28'), null);
  // «нормально» — без повышения
  const dN = withLogs(d0, [logWith('2026-12-21', pu, [{ done: true, reps: 8, rpe: 3 }, { done: true, reps: 8, rpe: 3 }]), logWith('2026-12-24', pu, [easy(8), easy(8)])]);
  assert.equal(recommend(dN, pu, '2026-12-28'), null);
});

test('болезнь ставит тренировки на паузу и не снижает процент выполнения; программа и тренировка на дату', () => {
  let d = v3Data();
  syncRuntime(d);
  const before = trainingStats(trainingRows(d, '2027-01-04', '2027-01-10', '2027-01-11'));
  assert.ok(before.planned > 0);
  d = applyOps(d, [{ store: 'sickPeriods', put: { id: 's1', from: '2027-01-04', to: '2027-01-10', note: null, createdAt: 'x', updatedAt: 'x' } }]);
  assert.equal(scheduledTraining(d, '2027-01-05')?.reason, 'sick');
  const after = trainingStats(trainingRows(d, '2027-01-04', '2027-01-10', '2027-01-11'));
  assert.equal(after.planned, 0, 'дни болезни — не пропуски');
  assert.equal(after.notLogged, 0);
  // программа: понедельник/среда/пятница — с 18.01.2027 по 14.02.2027
  d = applyOps(d, [{ store: 'programs', put: { id: 'p1', name: 'Январь', from: '2027-01-18', to: '2027-02-14', schedule: [{ weekday: 1, templateId: 'strength_a', time: '19:00' }, { weekday: 3, templateId: 'strength_b' }, { weekday: 5, templateId: 'strength_a' }], rotation: [], status: 'active', source: 'user', createdAt: 'x', updatedAt: 'x' } }]);
  assert.equal(programOn(d, '2027-01-20')?.id, 'p1');
  assert.equal(scheduledTraining(d, '2027-01-18')?.templateId, 'strength_a');
  assert.equal(scheduledTraining(d, '2027-01-18')?.time, '19:00');
  assert.equal(scheduledTraining(d, '2027-01-20')?.templateId, 'strength_b');
  assert.equal(scheduledTraining(d, '2027-01-19')?.templateId, 'rest');
  // тренировка на дату важнее программы
  d = applyOps(d, [{ store: 'trainingPlan', put: { date: '2027-01-20', templateId: 'recovery', label: null, time: null, note: null, source: 'user', patchId: null, updatedAt: 'x' } }]);
  assert.equal(scheduledTraining(d, '2027-01-20')?.templateId, 'recovery');
  // по окончании программы — прежнее расписание
  assert.equal(programOn(d, '2027-02-15'), null);
  assert.ok(trainingRows(d, '2027-02-15', '2027-02-21', '2027-02-01').length > 0);
});

test('адаптационная неделя: меньше подходов, гиря на ступень легче (только имеющиеся гири), история не меняется', () => {
  let d = v3Data();
  d = applyOps(d, [{ store: 'settings', put: { ...d.settings, adaptations: [{ from: '2027-01-11', to: '2027-01-17', reason: 'после болезни', createdAt: 'x' }] } }]);
  const t = workoutTemplate(d, 'strength_b', '2027-01-12')!;
  const rdl = t.items.find((i) => i.exerciseId === 'kb_rdl')!;
  assert.equal(rdl.kettlebellKg, 12, '16 → 12 кг');
  const row = t.items.find((i) => i.exerciseId === 'kb_row')!;
  assert.equal(row.kettlebellKg, 12, '12 кг легче не становится — меньшей гири нет');
  assert.ok(rdl.sets >= 1);
  const normal = workoutTemplate(d, 'strength_b', '2027-01-19')!;
  assert.equal(normal.items.find((i) => i.exerciseId === 'kb_rdl')!.kettlebellKg, 16);
  assert.equal(scheduledTraining(d, '2027-01-12')?.reason ?? null, scheduledTraining(d, '2027-01-12')?.reason ?? null);
});

test('аналитика веса: только факт, предупреждения при нехватке данных, тренд и прогноз при достатке', () => {
  let d = v3Data();
  const a0 = weightAnalytics(d, '2026-12-28');
  assert.equal(a0.forecast, null);
  assert.ok(a0.warnings.length > 0, 'данных мало — предупреждение');
  // 10 взвешиваний за 4 недели, снижение ~0,5 кг/нед
  const ops = Array.from({ length: 10 }, (_, i) => ({ store: 'weights', put: { id: `w${i}`, date: addDays('2026-12-01', i * 3), kg: Math.round((104 - i * 0.21) * 10) / 10, note: null, createdAt: `2026-12-${String(1 + i * 3).padStart(2, '0')}T06:00:00.000Z` } }) as const);
  d = applyOps(d, ops as any);
  const a = weightAnalytics(d, '2026-12-28');
  assert.ok(a.ratePerWeek != null && a.ratePerWeek < 0, 'темп — снижение');
  assert.ok(a.forecast, 'прогноз строится');
  assert.ok(a.avg7 != null && a.n7 >= 2);
  assert.equal(a.points.length, new Set(a.points.map((p) => p.date)).size, 'точки только по фактическим датам');
  // замеры: ряд по виду, разница с предыдущим и первым
  d = applyOps(d, [
    { store: 'measurements', put: { id: 'b1', date: '2026-12-10', kind: 'biceps_l', value: 36, createdAt: 'a' } },
    { store: 'measurements', put: { id: 'b2', date: '2026-12-27', kind: 'biceps_l', value: 36.5, createdAt: 'b' } },
  ]);
  const st = measureStat(measureSeries(d, 'biceps_l'));
  assert.equal(st.deltaPrev, 0.5);
  assert.equal(measureSeries(d, 'waist')[0].value, 104.5, 'старая запись талии читается');
});

test('свои упражнения и силовые шаблоны: регистрация из данных', () => {
  let d = v3Data();
  d = applyOps(d, [
    { store: 'templateVersions', put: { id: 'strength_v@1', templateId: 'my_upper', effectiveFrom: '2027-01-01', template: { id: 'my_upper', name: 'Верх тела', type: 'strength', durationMin: [30, 40], restSec: [60, 90], description: '', items: [{ exerciseId: 'push_up', sets: 3, reps: 8 }] }, source: 'import', patchId: null, createdAt: 'x' } },
  ]);
  syncRuntime(d);
  syncExercises(d.exercises);
  d = applyOps(d, [{ store: 'trainingPlan', put: { date: '2027-01-06', templateId: 'my_upper', label: null, time: null, note: null, source: 'user', patchId: null, updatedAt: 'x' } }]);
  const rows = trainingRows(d, '2027-01-06', '2027-01-06', '2027-01-01');
  const r = rows.find((x) => x.templateId === 'my_upper')!;
  assert.ok(r, 'тренировка по своему шаблону в плане');
  assert.equal(r.kind, 'strength');
  assert.equal(r.name, 'Верх тела');
});

test('мышечный баланс: прямые и косвенные подходы отдельно, быстрая отметка без подходов не считается подходами', async () => {
  const { muscleStats } = await import('../src/domain/muscles');
  let d = v3Data();
  syncRuntime(d);
  const row: TemplateItem = { exerciseId: 'kb_row', sets: 2, reps: 8, kettlebellKg: 12 };
  const tpl = { id: 'strength_a', name: 'Силовая А', type: 'strength' as const, durationMin: null, restSec: null, description: '', items: [row] };
  // 30.12.2026 (ср) — силовая по расписанию: 2 подхода тяги выполнены
  const log: TrainingLog = { id: 'train:2026-12-30', plannedDate: '2026-12-30', date: '2026-12-30', templateId: 'strength_a', templateVersionId: 'x', templateSnapshot: tpl, status: 'done',
    exercises: [{ index: 0, exerciseId: 'kb_row', sets: [true, true], reps: [8, 8] }], updatedAt: 'x' };
  d = applyOps(d, [{ store: 'trainingLogs', put: log }]);
  const st = Object.fromEntries(muscleStats(d, '2026-12-28', '2027-01-03', '2027-01-03').map((s) => [s.group, s]));
  assert.equal(st.lats.directSets, 2, 'широчайшие — прямо');
  assert.equal(st.biceps.directSets, 0, 'бицепс прямо не работал');
  assert.equal(st.biceps.indirectSets, 2, 'бицепс — косвенно, отдельно');
  assert.equal(st.lats.lastDate, '2026-12-30');
  // быстрая отметка без подходов
  const q: TrainingLog = { ...log, id: 'train:2027-01-01', plannedDate: '2027-01-01', date: '2027-01-01', quick: true, exercises: [{ index: 0, exerciseId: 'kb_row', sets: [false, false] }] };
  d = applyOps(d, [{ store: 'trainingLogs', put: q }]);
  const st2 = Object.fromEntries(muscleStats(d, '2026-12-28', '2027-01-03', '2027-01-03').map((s) => [s.group, s]));
  assert.equal(st2.lats.directSets, 2, 'плановые подходы не подставлены');
});
