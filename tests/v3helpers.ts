// Данные для проверок версии 3.0: база устройства (1.7.0 → 1.9.1 → 2.0) и она же после перехода на 3.0.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { applyOps, dataMigrationOps, storesToData } from '../src/state/model';
import type { AppData } from '../src/state/types';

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


/** База после перехода на 3.0 (28.12.2026). */
export function v3Data(): AppData {
  const d = v2Data();
  return applyOps(d, dataMigrationOps(d, '2026-12-28', '2026-12-28T10:00:00.000Z', '3.0.0'));
}
