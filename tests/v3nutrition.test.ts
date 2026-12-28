// Версия 3.0: свои ингредиенты и рецепты, сырой/готовый вес, план и факт КБЖУ, «съел другое».
import test from 'node:test';
import assert from 'node:assert/strict';
import { applyOps } from '../src/state/model';
import type { CustomProduct, CustomRecipe } from '../src/state/types';
import { syncRuntime } from '../src/domain/runtime';
import { dayPlanFact, rawQty, syncNutrition, isCustomRecipe } from '../src/domain/nutrition3';
import { DISHES, PRODUCTS, LIB_RECIPES, libDishId } from '../src/domain/catalog';
import { LIB, libVerified } from '../src/domain/weekly';
import { libNutrition } from '../src/domain/recipeLib';
import { v3Data } from './v3helpers';

const NOW = '2026-12-28T10:00:00.000Z';
const quinoa: CustomProduct = { id: 'u_quinoa', name: 'Киноа', category: 'Крупы', unit: 'g', nutr: { kcal: 368, p: 14, f: 6, c: 64, fiber: 7 }, cookedFactor: 2.7, storage: 'pantry', shelfDays: 365, pack: { size: 500, label: '500 г' }, priceRub: 300, source: 'import', createdAt: NOW, updatedAt: NOW };
const bowl: CustomRecipe = {
  id: 'u_quinoa_chicken', kind: 'main', title: 'Киноа с курицей', servings: 3,
  ingredients: [{ p: 'u_quinoa', q: 540, state: 'cooked' }, { p: 'chicken', q: 450, state: 'raw' }],
  steps: [{ t: 'Сварить киноа 15 минут', eq: 'плита', min: '15' }, { t: 'Обжарить курицу 10 минут', eq: 'плита', min: '10' }],
  time: { active: 20, total: 30 }, storage: { fridge_days: 3, freeze: true, freeze_months: 2 }, source: 'import', createdAt: NOW, updatedAt: NOW,
};

test('сырой и готовый вес: готовая масса пересчитывается в сырую по коэффициенту; без коэффициента — нет', () => {
  assert.equal(rawQty('rice', 300, 'cooked'), 100);
  assert.equal(rawQty('rice', 100, 'raw'), 100);
  assert.equal(rawQty('unknown_x', 100, 'cooked'), null);
  assert.equal(rawQty('u_quinoa', 270, 'cooked', { u_quinoa: quinoa }), 100);
});

test('свои ингредиенты и рецепты регистрируются, в автоподбор не попадают, удаляются при откате', () => {
  let d = v3Data();
  d = applyOps(d, [{ store: 'customProducts', put: quinoa }, { store: 'customRecipes', put: bowl }]);
  syncRuntime(d);
  assert.ok(PRODUCTS.u_quinoa, 'ингредиент в каталоге');
  assert.equal(PRODUCTS.u_quinoa.price, 600, '₽/кг по ориентиру упаковки');
  assert.ok(LIB.u_quinoa_chicken && isCustomRecipe('u_quinoa_chicken'));
  assert.ok(DISHES[libDishId('u_quinoa_chicken')], 'блюдо меню');
  assert.equal(LIB.u_quinoa_chicken.ingredients[0].q, 200, '540 г готовой киноа = 200 г сухой');
  assert.equal(libVerified(LIB.u_quinoa_chicken), false, 'в автоматический подбор не попадает');
  const n = libNutrition(LIB.u_quinoa_chicken);
  assert.ok(n.kcal > 300 && n.kcal < 600, `ккал на порцию ${n.kcal}`);
  // правка рецепта — пересчёт
  d = applyOps(d, [{ store: 'customRecipes', put: { ...bowl, servings: 2, updatedAt: 'x' } }]);
  syncRuntime(d);
  assert.ok(libNutrition(LIB.u_quinoa_chicken).kcal > n.kcal, 'КБЖУ пересчитаны');
  assert.equal(LIB_RECIPES.filter((r) => r.id === 'u_quinoa_chicken').length, 1, 'без дублей');
  // удаление (откат импорта)
  d = applyOps(d, [{ store: 'customRecipes', del: 'u_quinoa_chicken' }, { store: 'customProducts', del: 'u_quinoa' }]);
  syncNutrition(d);
  assert.equal(LIB.u_quinoa_chicken, undefined);
  assert.equal(PRODUCTS.u_quinoa, undefined);
  assert.equal(DISHES[libDishId('u_quinoa_chicken')], undefined);
});

test('план и факт КБЖУ: «съел» — по плану, «съел другое» — по введённому, без отметки — не нарушение', () => {
  let d = v3Data();
  syncRuntime(d);
  const date = Object.keys(d.planDays).filter((x) => x > '2026-12-28' && d.planDays[x].mealCards && !d.planDays[x].tripId && !d.planDays[x].relax).sort()[0];
  assert.ok(date, 'есть день с меню');
  const pf0 = dayPlanFact(d, date);
  assert.ok(pf0.plan && pf0.plan.kcal > 0);
  assert.equal(pf0.marked.length, 0);
  assert.equal(pf0.fact.kcal, 0, 'без отметок факт пуст, а не «как в плане»');
  d = applyOps(d, [
    { store: 'taskStatus', put: { taskId: `meal:${date}:breakfast`, date, kind: 'meal', status: 'done', updatedAt: NOW } },
    { store: 'taskStatus', put: { taskId: `meal:${date}:lunch`, date, kind: 'meal', status: 'skipped', actual: { title: 'Суп в кафе', kcal: 450, p: 20, f: 15, c: 50 }, updatedAt: NOW } },
  ]);
  const pf = dayPlanFact(d, date);
  const bf = d.planDays[date].mealCards!.breakfast;
  assert.equal(pf.marked.length, 2);
  assert.equal(pf.unmarked.length, 2);
  assert.ok(pf.fact.kcal >= 450 && pf.fact.kcal < pf.plan!.kcal + 450, `факт ${pf.fact.kcal}`);
  assert.deepEqual(pf.replaced, [{ slot: 'lunch', title: 'Суп в кафе', known: true }]);
  assert.ok(bf);
});
