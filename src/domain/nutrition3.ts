// Версия 3.0: свои рецепты и ингредиенты (из файла обновления или вручную), сырой/готовый вес, план и факт КБЖУ.
// Свои рецепты регистрируются в библиотеке и меню при каждом изменении данных. В автоматический подбор меню они
// не попадают (там только рецепты, прошедшие проверку сборки), но их можно поставить в меню вручную или файлом.
import type { AppData, CustomProduct, CustomRecipe, MealSlot, TaskStatusRec } from '../state/types';
import { MEAL_SLOTS } from '../state/types';
import type { ISODate } from '../lib/dates';
import { DISHES, LIB_PRODUCTS, LIB_RECIPES, PRODUCTS, dishNutrition, forgetLibEff, libDish, libDishId, libEff, sumNutrition, type Nutr, type Product } from './catalog';
import { EQUIP, type Equip, type LibRecipe } from './recipeCheck';
import { LIB_BY_ID, forgetLibNutrition, libNutrition } from './recipeLib';
import { LIB } from './weekly';
import { onSync } from './runtime';

/** Ориентир «готовая масса на 1 г сырого» для продуктов каталога (если в рецепте масса указана в готовом виде). */
export const COOKED_FACTOR: Record<string, number> = {
  rice: 3, buckwheat: 2.6, bulgur: 2.6, pasta: 2.3, oats: 2.5, lentils: 2.4, l_lentils_green: 2.4, potato: 1,
  chicken: 0.75, turkey: 0.75, l_chicken_thigh: 0.72, l_beef_lean: 0.68, beef_mince: 0.72, turkey_mince: 0.75, l_turkey_mince: 0.75, l_beef_mince: 0.72,
  pollock: 0.8, l_hake: 0.8, l_haddock: 0.8, trout: 0.8, l_trout: 0.8, l_pink_salmon: 0.8, l_shrimp: 0.8,
};
export function cookedFactorOf(pid: string, custom?: Record<string, CustomProduct>): number | null {
  return custom?.[pid]?.cookedFactor ?? COOKED_FACTOR[pid] ?? null;
}
/** Масса для закупки и расчёта (сырой вид). Готовая масса пересчитывается по коэффициенту; без коэффициента — null. */
export function rawQty(pid: string, q: number, state: 'raw' | 'cooked' | null | undefined, custom?: Record<string, CustomProduct>): number | null {
  if (state !== 'cooked') return q;
  const f = cookedFactorOf(pid, custom);
  return f ? Math.round((q / f) * 10) / 10 : null;
}

export function customProductToProduct(cp: CustomProduct): Product {
  const per = cp.unit === 'pcs' ? 1 : 1000;
  const price = cp.priceRub != null && cp.pack?.size ? Math.round((cp.priceRub / cp.pack.size) * per * 100) / 100 : 0;
  return {
    id: cp.id, name: cp.name, category: cp.category || 'Прочее', unit: cp.unit, nutr: { kcal: cp.nutr.kcal, p: cp.nutr.p, f: cp.nutr.f, c: cp.nutr.c }, nutr_src: 'ref',
    price, pack: cp.pack ?? { size: cp.unit === 'pcs' ? 1 : 100, label: cp.unit === 'pcs' ? '1 шт.' : '100 г' }, shelf_days: cp.shelfDays, storage: cp.storage,
    freezable: cp.storage !== 'pantry', edible_ratio: cp.edibleRatio ?? 1, piece_g: cp.pieceG ?? null, piece_label: null,
    note: cp.source === 'import' ? 'Добавлено файлом обновления; цена — ориентир, наличие не проверено' : 'Свой ингредиент; цена — ориентир',
    pantry: cp.storage === 'pantry', av: 'unverified',
  };
}

export function customRecipeToLib(r: CustomRecipe, custom?: Record<string, CustomProduct>): LibRecipe {
  const eq = (r.equipment ?? []).filter((x): x is Equip => (EQUIP as string[]).includes(x));
  return {
    id: r.id, kind: r.kind, title: r.title, cuisine: r.cuisine || 'домашняя', protein: 'смешанное', servings: r.servings,
    equipment: eq.length ? eq : ['плита'],
    ingredients: r.ingredients.map((i) => ({ p: i.p, q: rawQty(i.p, i.q, i.state, custom) ?? i.q, ...(i.note || i.state === 'cooked' ? { note: [i.note, i.state === 'cooked' ? `в готовом виде ${i.q} г` : null].filter(Boolean).join('; ') } : {}) })),
    steps: r.steps.map((s) => ({ t: s.t, ...(s.eq && (EQUIP as string[]).includes(s.eq) ? { eq: s.eq as Equip } : {}), ...(s.min ? { min: s.min } : {}) })),
    time: r.time, storage: { fridge_days: r.storage.fridge_days, freeze: r.storage.freeze, ...(r.storage.freeze_months ? { freeze_months: r.storage.freeze_months } : {}), ...(r.storage.note ? { note: r.storage.note } : {}) },
    tags: [...(r.tags ?? []), r.source === 'import' ? 'из файла обновления' : 'свой рецепт'],
  };
}

// ------------------------------------------------------------------ регистрация в библиотеке и меню

const BUILTIN_PRODUCTS = new Set(Object.keys(PRODUCTS));
const BUILTIN_RECIPES = new Set(LIB_RECIPES.map((r) => r.id));
export function isBuiltinProduct(id: string): boolean { return BUILTIN_PRODUCTS.has(id); }
export function isBuiltinRecipe(id: string): boolean { return BUILTIN_RECIPES.has(id); }
let REG_RECIPES = new Set<string>();
let REG_PRODUCTS = new Set<string>();
let LAST_R: unknown = null, LAST_P: unknown = null;

export function syncNutrition(data: Pick<AppData, 'customRecipes' | 'customProducts'>): void {
  if (data.customRecipes === LAST_R && data.customProducts === LAST_P) return;
  LAST_R = data.customRecipes; LAST_P = data.customProducts;
  const cps = data.customProducts ?? {};
  for (const id of REG_PRODUCTS) { if (!cps[id]) { delete PRODUCTS[id]; delete LIB_PRODUCTS[id]; } }
  REG_PRODUCTS = new Set();
  for (const cp of Object.values(cps)) {
    if (BUILTIN_PRODUCTS.has(cp.id)) continue; // встроенный не переопределяется
    const p = customProductToProduct(cp);
    PRODUCTS[cp.id] = p; LIB_PRODUCTS[cp.id] = p; REG_PRODUCTS.add(cp.id);
  }
  for (const id of REG_RECIPES) {
    const i = LIB_RECIPES.findIndex((r) => r.id === id);
    if (i >= 0) LIB_RECIPES.splice(i, 1);
    delete LIB[id]; delete LIB_BY_ID[id]; delete DISHES[libDishId(id)];
    forgetLibEff(id); forgetLibNutrition(id);
  }
  REG_RECIPES = new Set();
  for (const r of Object.values(data.customRecipes ?? {})) {
    if (BUILTIN_RECIPES.has(r.id)) continue; // id встроенного рецепта не переопределяется
    const lib = customRecipeToLib(r, cps);
    LIB_RECIPES.push(lib); LIB[r.id] = lib; LIB_BY_ID[r.id] = lib;
    forgetLibEff(r.id); forgetLibNutrition(r.id);
    DISHES[libDishId(r.id)] = libDish(libEff(lib).r);
    REG_RECIPES.add(r.id);
  }
}
onSync(syncNutrition);

export function isCustomRecipe(id: string): boolean { return REG_RECIPES.has(id); }

/** Клетчатка на порцию: только по ингредиентам, у которых она известна. */
export function recipeFiber(r: LibRecipe, custom?: Record<string, CustomProduct>): { g: number | null; complete: boolean } {
  let g = 0, complete = true, any = false;
  for (const i of r.ingredients) {
    const f = custom?.[i.p]?.nutr.fiber;
    if (f == null) { complete = false; continue; }
    const p = PRODUCTS[i.p];
    const grams = p?.unit === 'pcs' ? i.q * (p.piece_g ?? 0) : i.q;
    g += (grams / 100) * f; any = true;
  }
  return { g: any ? Math.round((g / r.servings) * 10) / 10 : null, complete };
}

// ------------------------------------------------------------------ план и факт КБЖУ

export interface DayPlanFact {
  date: ISODate;
  plan: Nutr | null;
  /** Факт по отмеченным приёмам: «съел» — по плану, «съел другое» — фактические значения, «пропустил» — 0. */
  fact: Nutr;
  marked: MealSlot[];
  unmarked: MealSlot[];
  replaced: { slot: MealSlot; title: string; known: boolean }[];
  skipped: MealSlot[];
  relax: boolean;
  trip: boolean;
}
const Z = (): Nutr => ({ kcal: 0, p: 0, f: 0, c: 0 });
const add = (a: Nutr, b: Partial<Nutr>): Nutr => ({ kcal: a.kcal + (b.kcal ?? 0), p: a.p + (b.p ?? 0), f: a.f + (b.f ?? 0), c: a.c + (b.c ?? 0) });
const rnd = (n: Nutr): Nutr => ({ kcal: Math.round(n.kcal), p: Math.round(n.p), f: Math.round(n.f), c: Math.round(n.c) });

/** КБЖУ фактически съеденного вместо плана (по рецепту и порциям или по введённым значениям). */
export function actualNutrition(a: NonNullable<TaskStatusRec['actual']>): Nutr | null {
  if (a.kcal != null) return { kcal: a.kcal, p: a.p ?? 0, f: a.f ?? 0, c: a.c ?? 0 };
  if (a.recipeId && LIB[a.recipeId]) { const n = libNutrition(LIB[a.recipeId]); const k = a.portions ?? 1; return { kcal: n.kcal * k, p: n.p * k, f: n.f * k, c: n.c * k }; }
  return null;
}

export function dayPlanFact(data: AppData, date: ISODate): DayPlanFact {
  const day = data.planDays[date];
  const out: DayPlanFact = { date, plan: null, fact: Z(), marked: [], unmarked: [], replaced: [], skipped: [], relax: !!day?.relax, trip: !!day?.tripId };
  if (!day?.mealCards || day.tripId) return out;
  let plan = Z(), fact = Z();
  for (const s of MEAL_SLOTS) {
    const card = day.mealCards[s];
    if (!card || card.cancelled) continue;
    const pn = sumNutrition(card.parts.map((p) => dishNutrition(p.dishId, p.qty)));
    plan = add(plan, pn);
    const rec = data.taskStatus[`meal:${date}:${s}`];
    if (rec?.actual) {
      const an = actualNutrition(rec.actual);
      out.replaced.push({ slot: s, title: rec.actual.title, known: !!an });
      if (an) fact = add(fact, an);
      out.marked.push(s);
    } else if (rec?.status === 'done') { fact = add(fact, pn); out.marked.push(s); }
    else if (rec?.status === 'skipped') { out.skipped.push(s); out.marked.push(s); }
    else out.unmarked.push(s);
  }
  out.plan = rnd(plan);
  out.fact = rnd(fact);
  return out;
}

/** Цели по питанию: из настроек (файл обновления или вручную), иначе — ориентир калорий из целей. */
export function nutritionTargetsOf(data: AppData): { kcal: number; proteinG: number; fatG: number | null; carbsG: number | null; fiberG: number | null } {
  const t = data.settings.nutritionTargets;
  return { kcal: t?.kcal ?? data.settings.goals.kcalReference, proteinG: t?.proteinG ?? 165, fatG: t?.fatG ?? null, carbsG: t?.carbsG ?? null, fiberG: t?.fiberG ?? null };
}
