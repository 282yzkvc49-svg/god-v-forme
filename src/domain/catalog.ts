// Справочник продуктов и блюд плана питания (src/data/plan_template.json, собирается tools/build_av_plan.py
// из комплекта «Азбука вкуса»; прежнее меню — только для истории, помечено archived).
// Здесь — пищевая ценность, развёртка блюда в продукты и форматирование количеств.
import tpl from '../data/plan_template.json';
import type { AvProductRec, MealSlot, ProductSub } from '../state/types';
import { EXTRA_DISHES } from './extraDishes';
import libIngredients from '../data/library/ingredients.json';
import libBreakfasts from '../data/library/breakfasts.json';
import libSnacks from '../data/library/snacks.json';
import libMains from '../data/library/mains.json';
import avCheck from '../data/library/av_check.json';
import type { LibRecipe } from './recipeCheck';

export interface Nutr { kcal: number; p: number; f: number; c: number }

export interface Product {
  id: string;
  name: string;
  category: string;
  unit: 'g' | 'ml' | 'pcs';
  nutr: Nutr;
  nutr_src: 'ref' | 'label';
  price: number; // ₽ за кг, л или шт.
  pack: { size: number; label: string };
  shelf_days: number;
  storage: 'fridge' | 'freezer' | 'pantry';
  freezable: boolean;
  edible_ratio: number;
  piece_g: number | null;
  piece_label: string | null;
  note: string | null;
  pantry: boolean;
  /** Убран из меню; остаётся только для истории прошедших дней (например, скумбрия → горбуша). */
  archived?: boolean;
  /** Товар av.ru: ссылка на карточку товара или на подборку категории. */
  url?: string;
  listing_status?: 'individual_product_page' | 'category_listing';
  /** Наличие по адресу доставки не проверено, пока заказ не оформлен. */
  availability?: 'not_verified';
  /** Цена упаковки на av.ru (ориентир на дату снимка, не корзина). */
  pack_price?: number;
  av_category?: string;
  av_note?: string | null;
  checked_date?: string | null;
  /** Название исходного товара, если этот заменён по подтверждению пользователя. */
  substituteFor?: string | null;
  /** Ингредиент библиотеки: 'unverified' — карточка av.ru не проверена; 'missing' — на av.ru не найден (нужна замена). */
  av?: 'unverified' | 'missing';
  /** Источник справочной пищевой ценности. */
  ref?: string;
}

export interface DishIngr { product: string; qty: number; note: string | null }
export interface DishStep { text: string; temperature_c: string | null; minutes: string | null }

export interface Dish {
  id: string;
  title: string;
  short: string;
  category: 'main' | 'side' | 'veg' | 'protein' | 'breakfast' | 'snack' | 'lunch' | 'dinner' | 'other';
  kind: 'batch' | 'fresh';
  unit: 'portion' | 'g';
  unit_label: string | null;
  cooked_factor: number | null;
  serving_g: number | null;
  ingredients: DishIngr[];
  spices: string[];
  steps: DishStep[];
  method: string;
  storage: { place: 'fridge' | 'pantry'; days: number; freezable: boolean };
  note: string | null;
  legacy: string | null;
  /** Убрано из меню и списка рецептов; остаётся только для истории прошедших дней. */
  archived?: boolean;
  active_minutes?: number | null;
  portable?: boolean | null;
  storage_text?: string | null;
  /** Оценка из комплекта (для сверки; в приложении калорийность считается по продуктам). */
  nutrition_estimate?: Nutr;
  /** Не из комплекта: добавлено корректировкой по фактическим покупкам. */
  extra?: boolean;
  /** Рецепт библиотеки (id в библиотеке): ингредиенты — на одну порцию партии. */
  library?: string;
}

export interface TplPart { dish: string; qty: number; fresh: boolean }
export interface TplDay { day: number; relax: boolean; meals: Record<MealSlot, { parts: TplPart[] }> | null; seed_date?: string }
export interface TplUse { day: number; slot: MealSlot; qty: number; via: string | null; storage: string }
export interface TplBlock {
  id: string; day: number; when: 'morning' | 'evening'; kind: 'main' | 'quick'; items: { dish: string; uses: TplUse[] }[];
  /** Готовка закреплена за днём меню (как в комплекте), а не подбирается по ближайшему свободному вечеру. */
  pinned?: boolean;
  seed_date?: string;
}

export interface SeedOrderLine { product: string; need: number; packs: number; cost: number; leftover: number }
export interface SeedSource {
  seed_id: string; schema_version: string; price_snapshot: string; address_delivery_status: string; dining_rules: string[];
  protein_target: number; validation: Record<string, unknown>;
  calendar: { date: string; type: 'home' | 'travel' | 'relax'; city: string | null; meals: Record<MealSlot, string> | null }[];
  cooking: { id: string; date: string; items: { dish: string; servings: number; uses: [string, string][] }[] }[];
  orders: { id: string; date: string; title: string; period: [string, string]; subtotal: number; note: string | null; lines: SeedOrderLine[] }[];
  kcal: { avg: number; min: number; max: number; protein: number };
  /** Замены товарных карточек по сравнению с прошлой версией комплекта. */
  audit?: { id: string; old: string | null; new: string; note: string; removed: boolean; now: string | null; name: string | null; recipes: string[] }[];
}

export interface PlanTemplate {
  id: string;
  title: string;
  base_start: string;
  length: number;
  relax_day: number;
  kcal_target: number;
  budget_rub: number;
  nutrition_sources: string;
  price_note: string;
  categories: string[];
  products: Product[];
  dishes: Dish[];
  days: TplDay[];
  blocks: TplBlock[];
  topup_candidates: number[];
  source?: SeedSource;
}

export const TEMPLATE: PlanTemplate = tpl as any;
// блюда корректировок по факту — к рецептам комплекта (помечены extra)
for (const d of EXTRA_DISHES) if (!TEMPLATE.dishes.some((x) => x.id === d.id)) TEMPLATE.dishes.push(d);
export const PRODUCTS: Record<string, Product> = Object.fromEntries(TEMPLATE.products.map((p) => [p.id, p]));
/** Ингредиенты библиотеки рецептов, которых нет в каталоге меню (не av.ru-карточки: цена и наличие не подтверждены). */
export const LIB_PRODUCTS: Record<string, Product> = {};

// ------------------------------------------------------------------ проверка товаров на av.ru (src/data/library/av_check.json)

/** Результат проверки карточки товара av.ru. «listed» — карточка открыта, цена указана, отметок «нет в наличии» нет
 * на дату проверки; наличие по адресу доставки av.ru показывает только в корзине при заказе. */
export interface AvInfo {
  status: 'listed' | 'not_found';
  url?: string;
  name?: string;
  pack?: { size: number; unit: string; label: string };
  price?: number;
  checkedAt: string;
  /** КБЖУ на 100 г с карточки товара (если указано). */
  label?: Nutr | null;
  note?: string;
  alts?: string[];
}
export const AV_CHECK: Record<string, AvInfo> = avCheck as unknown as Record<string, AvInfo>;

for (const raw of libIngredients as unknown as Partial<Product>[]) {
  const x = raw as Product;
  if (PRODUCTS[x.id]) continue;
  let p: Product = { ...x, price: x.price ?? 0, note: x.note ?? null, pantry: x.pantry ?? x.storage === 'pantry', piece_label: x.piece_label ?? null };
  const av = AV_CHECK[p.id];
  if (av?.status === 'listed') {
    // товар библиотеки найден на av.ru: упаковка, цена и КБЖУ — с карточки (если КБЖУ на карточке есть)
    p = {
      ...p, av: undefined, url: av.url, checked_date: av.checkedAt, availability: 'not_verified',
      pack: av.pack ? { size: av.pack.size, label: av.pack.label } : p.pack, pack_price: av.price,
      price: av.price && av.pack?.size ? Math.round((av.price / av.pack.size) * 1000 * 100) / 100 : p.price,
      ...(av.label ? { nutr: av.label, nutr_src: 'label' as const } : {}),
      av_note: av.note || null,
    };
  } else if (av?.status === 'not_found') p = { ...p, av: 'missing', av_note: av.note || null };
  LIB_PRODUCTS[p.id] = p;
  PRODUCTS[p.id] = p;
}

/** Что купить на av.ru для продукта: карточка, упаковка, цена и дата проверки.
 * Для продуктов прежнего меню название и КБЖУ в истории не меняются — новая карточка влияет только на закупку. */
export interface BuyInfo { status: 'listed' | 'missing' | 'unchecked'; name: string; url: string | null; packSize: number; packLabel: string; packPrice: number | null; checkedAt: string | null; label: Nutr | null; note: string | null }
export function buyInfo(pid: string): BuyInfo {
  const p = PRODUCTS[pid];
  const av = AV_CHECK[pid];
  if (av?.status === 'listed') {
    return { status: 'listed', name: av.name ?? p?.name ?? pid, url: av.url ?? null, packSize: av.pack?.size ?? p?.pack.size ?? 0, packLabel: av.pack?.label ?? p?.pack.label ?? '',
      packPrice: av.price ?? null, checkedAt: av.checkedAt, label: av.label ?? null, note: av.note || null };
  }
  if (av?.status === 'not_found') return { status: 'missing', name: p?.name ?? pid, url: null, packSize: p?.pack.size ?? 0, packLabel: p?.pack.label ?? '', packPrice: null, checkedAt: av.checkedAt, label: null, note: av.note || null };
  // товары прежнего меню: карточка av.ru из проверки 14.11 (в справочнике)
  if (p && p.url && typeof p.pack_price === 'number' && !p.av) {
    return { status: 'listed', name: p.name, url: p.url, packSize: p.pack.size, packLabel: p.pack.label, packPrice: p.pack_price, checkedAt: p.checked_date ?? null,
      label: p.nutr_src === 'label' ? p.nutr : null, note: p.av_note ?? null };
  }
  return { status: 'unchecked', name: p?.name ?? pid, url: null, packSize: p?.pack.size ?? 0, packLabel: p?.pack.label ?? '', packPrice: null, checkedAt: null, label: null, note: null };
}

/** Замены товаров, которых нет на av.ru: та же роль в блюде, граммовка × ratio. КБЖУ и стоимость считаются по замене. */
export const AV_SUBS: Record<string, { to: string; ratio?: number; note: string }> = {
  pollock: { to: 'l_haddock', ratio: 1.15, note: 'филе минтая нет на av.ru — пикша (нежирная белая рыба, на 15% больше по белку)' },
  l_pink_salmon: { to: 'l_trout', ratio: 1.15, note: 'филе горбуши нет на av.ru — стейк форели (с поправкой на кость)' },
  l_quinoa: { to: 'bulgur', note: 'киноа нет на av.ru — булгур (варить 12 минут)' },
  l_pekin: { to: 'l_cabbage', note: 'пекинской капусты нет на av.ru — белокочанная' },
  l_lentils_green: { to: 'lentils', note: 'зелёной чечевицы нет на av.ru — красная (варится быстрее, разваривается)' },
  l_split_peas: { to: 'lentils', note: 'колотого гороха нет на av.ru — красная чечевица (варить 20 минут)' },
  l_flax: { to: 'l_chia', note: 'семян льна нет на av.ru — чиа' },
  l_pumpkin: { to: 'carrot', note: 'тыква на av.ru только целиком ≈10 кг — морковь (так же запекать)' },
  l_squid: { to: 'l_hake', ratio: 1.1, note: 'сырого кальмара нет на av.ru — филе хека (готовить до непрозрачности, 4–6 минут)' },
};
/** Чем заменить товар, которого нет в магазине: сначала заранее подобранная замена, затем товары той же категории,
 * найденные на av.ru (с ценой упаковки и КБЖУ на 100 г для сравнения). */
export function subCandidates(pid: string, limit = 4): { to: string; ratio: number; note: string }[] {
  const p = PRODUCTS[pid];
  if (!p) return [];
  const out: { to: string; ratio: number; note: string }[] = [];
  const pre = AV_SUBS[pid];
  if (pre && buyInfo(pre.to).status === 'listed') out.push({ to: pre.to, ratio: pre.ratio ?? 1, note: pre.note });
  const same = Object.values(PRODUCTS)
    .filter((x) => x.id !== pid && !x.archived && x.category === p.category && x.unit === p.unit && buyInfo(x.id).status === 'listed' && !out.some((o) => o.to === x.id))
    .sort((a, b) => Math.abs(a.nutr.p - p.nutr.p) + Math.abs(a.nutr.kcal - p.nutr.kcal) / 10 - (Math.abs(b.nutr.p - p.nutr.p) + Math.abs(b.nutr.kcal - p.nutr.kcal) / 10));
  for (const x of same) { if (out.length >= limit) break; out.push({ to: x.id, ratio: 1, note: 'та же категория товаров' }); }
  return out;
}

export function avSub(pid: string): { to: string; ratio: number; note: string } | null {
  const s = AV_SUBS[pid];
  if (!s || buyInfo(pid).status === 'listed') return null;
  return { to: s.to, ratio: s.ratio ?? 1, note: s.note };
}
export const DISHES: Record<string, Dish> = Object.fromEntries(TEMPLATE.dishes.map((d) => [d.id, d]));

// ------------------------------------------------------------------ библиотека рецептов как блюда меню

export const LIB_RECIPES: LibRecipe[] = [...(libBreakfasts as unknown as LibRecipe[]), ...(libSnacks as unknown as LibRecipe[]), ...(libMains as unknown as LibRecipe[])];
export const libDishId = (recipeId: string) => `lib-${recipeId}`;

export interface LibSub { from: string; to: string; q: number; toQ: number; note: string }
const EFF = new Map<string, { r: LibRecipe; subs: LibSub[] }>();
/** Версия 3.0: свой рецепт изменён — пересчитать «как готовить сейчас». */
export function forgetLibEff(id: string): void { EFF.delete(id); }
/** Рецепт «как готовить сейчас»: товары, которых нет на av.ru, заменены (граммовка, КБЖУ и стоимость — по замене). */
export function libEff(r: LibRecipe): { r: LibRecipe; subs: LibSub[] } {
  let e = EFF.get(r.id);
  if (e && e.r.id === r.id) return e;
  const subs: LibSub[] = [];
  const ingredients = r.ingredients.map((i) => {
    const s = avSub(i.p);
    if (!s) return i;
    const toQ = Math.round(i.q * s.ratio);
    subs.push({ from: i.p, to: s.to, q: i.q, toQ, note: s.note });
    return { ...i, p: s.to, q: toQ, note: [i.note, `вместо: ${PRODUCTS[i.p]?.name ?? i.p}`].filter(Boolean).join('; ') };
  });
  e = { r: subs.length ? { ...r, ingredients } : r, subs };
  EFF.set(r.id, e);
  return e;
}
/** Рецепт библиотеки → блюдо меню (ингредиенты на одну порцию; партия — servings порций). */
export function libDish(r: LibRecipe): Dish {
  const st = r.storage;
  const storageText = st.fridge_days === 0 ? 'Есть сразу' : `Холодильник до ${st.fridge_days} сут.${st.freeze ? `; морозилка до ${st.freeze_months} мес.` : '; не замораживать'}`;
  return {
    id: libDishId(r.id), title: r.title, short: r.title, category: r.kind, kind: r.kind === 'main' ? 'batch' : 'fresh', unit: 'portion',
    unit_label: null, cooked_factor: null, serving_g: null,
    ingredients: r.ingredients.map((i) => ({ product: i.p, qty: Math.round((i.q / r.servings) * 1000) / 1000, note: i.note ?? null })),
    spices: [], steps: r.steps.map((x) => ({ text: x.eq ? `${x.eq}${x.temp ? `, ${x.temp}` : ''}: ${x.t}` : x.t, temperature_c: x.temp ?? null, minutes: x.min && x.min !== '—' ? x.min : null })),
    method: r.equipment.join(' + '), storage: { place: 'fridge', days: st.fridge_days, freezable: st.freeze }, note: st.note ?? null, legacy: null,
    active_minutes: r.time.active, portable: r.tags.includes('на работу'), storage_text: storageText, extra: true, library: r.id,
  };
}
for (const r of LIB_RECIPES) DISHES[libDishId(r.id)] = libDish(libEff(r).r);

// ------------------------------------------------------------------ добавки к дню

/**
 * Добавки к дню — простые продукты без готовки (кроме яиц): доводят калорийность и белок дня до цели и
 * доедают остатки упаковок. Подбираются планировщиком к перекусу, обеду или завтраку.
 */
export interface Addon { id: string; p: string; q: number; slot: MealSlot; title: string; group: 'dairy' | 'nuts' | 'fruit' | 'bread' | 'egg'; steps?: string[] }
export const ADDONS: Addon[] = [
  { id: 'add-curd', p: 'curd', q: 200, slot: 'snack', group: 'dairy', title: 'Творог 5%, 200 г' },
  { id: 'add-greek', p: 'l_greek_yogurt', q: 200, slot: 'snack', group: 'dairy', title: 'Греческий йогурт, 200 г' },
  { id: 'add-yogurt', p: 'yogurt', q: 250, slot: 'snack', group: 'dairy', title: 'Йогурт натуральный, 250 г' },
  { id: 'add-kefir', p: 'l_kefir', q: 250, slot: 'snack', group: 'dairy', title: 'Кефир, 250 г' },
  { id: 'add-almonds', p: 'almonds', q: 30, slot: 'snack', group: 'nuts', title: 'Миндаль, 30 г' },
  { id: 'add-walnuts', p: 'walnuts', q: 25, slot: 'snack', group: 'nuts', title: 'Грецкие орехи, 25 г' },
  { id: 'add-pumpkin', p: 'l_pumpkin_seeds', q: 25, slot: 'snack', group: 'nuts', title: 'Тыквенные семечки, 25 г' },
  { id: 'add-banana', p: 'banana', q: 120, slot: 'snack', group: 'fruit', title: 'Банан' },
  { id: 'add-apple', p: 'apple', q: 150, slot: 'snack', group: 'fruit', title: 'Яблоко' },
  { id: 'add-bread', p: 'bread', q: 60, slot: 'lunch', group: 'bread', title: 'Хлеб на закваске, 2 ломтика (60 г)' },
  { id: 'add-rye', p: 'l_bread_rye', q: 60, slot: 'lunch', group: 'bread', title: 'Ржаной хлеб, 2 ломтика (60 г)' },
  { id: 'add-eggs', p: 'egg', q: 2, slot: 'breakfast', group: 'egg', title: '2 варёных яйца', steps: ['Сварить 9–10 минут (можно накануне), остудить в холодной воде'] },
  { id: 'add-cheese', p: 'l_cheese_light', q: 30, slot: 'breakfast', group: 'dairy', title: 'Сыр 15%, 30 г' },
];
export const ADDON: Record<string, Addon> = Object.fromEntries(ADDONS.map((a) => [a.id, a]));
for (const a of ADDONS) {
  const p = PRODUCTS[a.p];
  if (!p) continue;
  DISHES[a.id] = {
    id: a.id, title: `Добавка: ${a.title.charAt(0).toLowerCase()}${a.title.slice(1)}`, short: a.title, category: a.slot === 'snack' ? 'snack' : a.slot === 'breakfast' ? 'breakfast' : 'side',
    kind: 'fresh', unit: 'portion', unit_label: null, cooked_factor: null, serving_g: null,
    ingredients: [{ product: a.p, qty: a.q, note: null }], spices: [],
    steps: (a.steps ?? ['Без готовки']).map((text) => ({ text, temperature_c: null, minutes: null })),
    method: a.steps ? 'плита' : 'без нагрева', storage: { place: p.storage === 'pantry' ? 'pantry' : 'fridge', days: p.shelf_days, freezable: false }, note: null, legacy: null,
    active_minutes: a.steps ? 2 : 0, portable: true, storage_text: null, extra: true,
  };
}

// ------------------------------------------------------------------ замены недоступных товаров

/** Товары комплекта без замен — исходные данные для сброса. */
export const BASE_PRODUCTS: Record<string, Product> = Object.fromEntries([...TEMPLATE.products, ...Object.values(LIB_PRODUCTS)].map((p) => [p.id, { ...p }]));
const QTY_FACTOR: Record<string, number> = {};
const SUBBED = new Set<string>();
const PROTEIN_CATS = ['Мясо и птица', 'Рыба и морепродукты', 'Яйца', 'Молочные продукты'];

/** Граммовка в рецептах при замене: сохраняет белок (мясо, рыба, яйца, молочное) или калорийность. */
export function subQtyFactor(base: Product, nutr: ProductSub['nutr']): number {
  if (!nutr) return 1;
  const protein = PROTEIN_CATS.includes(base.category);
  const a = protein ? base.nutr.p : base.nutr.kcal;
  const b = protein ? nutr.p : nutr.kcal;
  if (!(a > 0) || !(b > 0)) return 1;
  const f = Math.min(1.5, Math.max(0.67, a / b));
  return Math.round(f * 20) / 20;
}

function packLabel(base: Product, size: number): string {
  return `упаковка ${size} ${base.unit === 'pcs' ? 'шт.' : base.unit === 'ml' ? 'мл' : 'г'}`;
}

/** Товар с заменой (для предпросмотра и для каталога). */
export function substitutedProduct(base: Product, sub: ProductSub): Product {
  const from = sub.catalogId ? BASE_PRODUCTS[sub.catalogId] : null;
  return {
    ...base,
    name: sub.name, url: sub.url, listing_status: 'individual_product_page', availability: 'not_verified',
    pack: { size: sub.packSize, label: from && from.pack.size === sub.packSize ? from.pack.label : packLabel(base, sub.packSize) },
    pack_price: sub.packPrice, price: Math.round(sub.packPrice / sub.packSize * (base.unit === 'pcs' ? 1 : 1000) * 100) / 100,
    nutr: sub.nutr ?? base.nutr, edible_ratio: sub.edibleRatio ?? (from ? from.edible_ratio : base.edible_ratio),
    storage: from ? from.storage : base.storage, shelf_days: from ? from.shelf_days : base.shelf_days, freezable: from ? from.freezable : base.freezable,
    piece_g: from ? from.piece_g : base.piece_g, note: `замена вместо «${base.name}»`, av_note: null, substituteFor: base.name, checked_date: sub.confirmedAt.slice(0, 10),
  };
}

/**
 * Применяет подтверждённые замены к справочнику: рецепты, готовки, закупки и калорийность считаются уже
 * по заменённому товару (граммовка × коэффициент). Вызывается при каждом изменении данных.
 */
export function applyProductSubs(recs: Record<string, AvProductRec> | undefined): void {
  for (const id of SUBBED) { PRODUCTS[id] = { ...BASE_PRODUCTS[id] }; delete QTY_FACTOR[id]; }
  SUBBED.clear();
  for (const r of Object.values(recs ?? {})) {
    const base = BASE_PRODUCTS[r.productId];
    if (!r.sub || !base || base.archived) continue;
    PRODUCTS[r.productId] = substitutedProduct(base, r.sub);
    if (r.sub.qtyFactor !== 1) QTY_FACTOR[r.productId] = r.sub.qtyFactor;
    SUBBED.add(r.productId);
  }
}

export function qtyFactor(productId: string): number { return QTY_FACTOR[productId] ?? 1; }
export function isSubstituted(productId: string): boolean { return SUBBED.has(productId); }

/**
 * Ингредиент — вложенное блюдо из партии (прежнее меню) или продукт. В рецептах комплекта все ингредиенты —
 * товары, и их id могут совпадать с id прежних блюд (trout, bread): для действующих блюд продукт важнее.
 */
export function subDishOf(parent: Dish | undefined, id: string): Dish | null {
  const sub = DISHES[id];
  if (!sub) return null;
  if (parent && !parent.archived && PRODUCTS[id]) return null;
  return sub;
}

export function isDish(id: string): boolean {
  return !!DISHES[id] && !DISHES[id].archived;
}

/** Масса в граммах для расчёта пищевой ценности (штуки → граммы). */
function grams(p: Product, qty: number): number {
  return p.unit === 'pcs' ? qty * (p.piece_g ?? 0) : qty;
}

export interface DishNutrition extends Nutr { labelProducts: string[] }

/** Пищевая ценность qty единиц блюда (вложенные блюда из партии — тоже). */
export function dishNutrition(dishId: string, qty: number): DishNutrition {
  const out: DishNutrition = { kcal: 0, p: 0, f: 0, c: 0, labelProducts: [] };
  const d = DISHES[dishId];
  if (!d) return out;
  for (const i of d.ingredients) {
    if (subDishOf(d, i.product)) {
      const n = dishNutrition(i.product, i.qty * qty);
      out.kcal += n.kcal; out.p += n.p; out.f += n.f; out.c += n.c;
      for (const l of n.labelProducts) if (!out.labelProducts.includes(l)) out.labelProducts.push(l);
      continue;
    }
    const p = PRODUCTS[i.product];
    if (!p) continue;
    const g = grams(p, i.qty * qty * qtyFactor(i.product)) / 100;
    out.kcal += p.nutr.kcal * g; out.p += p.nutr.p * g; out.f += p.nutr.f * g; out.c += p.nutr.c * g;
    if (p.nutr_src === 'label' && !out.labelProducts.includes(p.name)) out.labelProducts.push(p.name);
  }
  return out;
}

export function sumNutrition(list: DishNutrition[]): DishNutrition {
  const out: DishNutrition = { kcal: 0, p: 0, f: 0, c: 0, labelProducts: [] };
  for (const n of list) {
    out.kcal += n.kcal; out.p += n.p; out.f += n.f; out.c += n.c;
    for (const l of n.labelProducts) if (!out.labelProducts.includes(l)) out.labelProducts.push(l);
  }
  return out;
}

/** Текст калорийности: число — только если все продукты из справочника. */
export function kcalText(n: DishNutrition): { main: string; detail: string | null; verified: boolean } {
  const k = Math.round(n.kcal / 10) * 10;
  const bju = `Б ${Math.round(n.p)} · Ж ${Math.round(n.f)} · У ${Math.round(n.c)} г`;
  if (!n.labelProducts.length) return { main: `≈${k} ккал`, detail: `${bju} (справочные данные)`, verified: true };
  return {
    main: 'Калорийность требует уточнения',
    detail: `Без учёта марки ≈${k} ккал, ${bju}. Уточните по этикетке: ${n.labelProducts.join(', ')}.`,
    verified: false,
  };
}

/** Продукты на qty единиц блюда. includeNested — разворачивать ли вложенные блюда из партии. */
export function dishProducts(dishId: string, qty: number, includeNested: boolean): Map<string, number> {
  const out = new Map<string, number>();
  const d = DISHES[dishId];
  if (!d) return out;
  for (const i of d.ingredients) {
    const q = i.qty * qty;
    if (subDishOf(d, i.product)) {
      if (!includeNested) continue;
      for (const [k, v] of dishProducts(i.product, q, true)) out.set(k, (out.get(k) ?? 0) + v);
      continue;
    }
    out.set(i.product, (out.get(i.product) ?? 0) + q * qtyFactor(i.product));
  }
  return out;
}

/** Штучные продукты в партии округляем до целых (1/3 яйца × 3 порции = 1 яйцо). */
export function roundBatch(p: Product, qty: number): number {
  if (p.unit === 'pcs') return Math.max(1, Math.ceil(qty - 0.05));
  return Math.round(qty);
}

const nf1 = new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 1 });
const nf2 = new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 2 });

function frac(x: number): string {
  const whole = Math.floor(x + 1e-6);
  const r = x - whole;
  const f = Math.abs(r - 1 / 3) < 0.02 ? '⅓' : Math.abs(r - 2 / 3) < 0.02 ? '⅔' : Math.abs(r - 0.5) < 0.02 ? '½'
    : Math.abs(r - 0.25) < 0.02 ? '¼' : Math.abs(r - 0.75) < 0.02 ? '¾' : r < 0.02 ? '' : null;
  if (f === null) return nf1.format(x);
  return whole ? `${whole}${f}` : f || '0';
}

/** «220 г», «1,2 кг», «300 мл», «2 шт.», «⅓ шт.» */
export function fmtAmount(qty: number, unit: 'g' | 'ml' | 'pcs'): string {
  if (unit === 'pcs') return `${frac(qty)} шт.`;
  const q = qty < 10 ? Math.round(qty * 2) / 2 : Math.round(qty);
  if (unit === 'g') return q >= 1000 ? `${nf2.format(q / 1000)} кг` : `${nf1.format(q)} г`;
  return q >= 1000 ? `${nf2.format(q / 1000)} л` : `${nf1.format(q)} мл`;
}

export function productAmount(productId: string, qty: number): string {
  const p = PRODUCTS[productId];
  return p ? fmtAmount(qty, p.unit) : `${qty}`;
}

/** Количество блюда: «1 порция», «2 порции», «90 г сухого риса». */
export function dishAmount(dishId: string, qty: number): string {
  const d = DISHES[dishId];
  if (!d) return String(qty);
  if (d.unit === 'g') return `${Math.round(qty)} ${d.unit_label ?? 'г'}`;
  const n = Math.round(qty * 100) / 100;
  const word = Math.abs(n % 10) === 1 && Math.abs(n % 100) !== 11 ? 'порция'
    : [2, 3, 4].includes(Math.abs(n % 10)) && ![12, 13, 14].includes(Math.abs(n % 100)) ? 'порции' : 'порций';
  return `${frac(n)} ${Number.isInteger(n) ? word : 'порции'}`;
}

/** Примерная масса готового: для крупы и картофеля — по выходу, для порций — вес порции. */
export function cookedWeight(dishId: string, qty: number): number | null {
  const d = DISHES[dishId];
  if (!d) return null;
  if (d.unit === 'g') return d.cooked_factor ? Math.round(qty * d.cooked_factor / 5) * 5 : null;
  return d.serving_g ? Math.round(qty * d.serving_g / 5) * 5 : null;
}

export interface IngrLine { productId: string | null; dishId: string | null; name: string; amount: string; note: string | null; qty: number }

/** Ингредиенты блюда на qty единиц для показа (вложенное блюдо из партии — одной строкой). */
export function ingredientLines(dishId: string, qty: number, batchRound = false): IngrLine[] {
  const d = DISHES[dishId];
  if (!d) return [];
  const out: IngrLine[] = [];
  for (const i of d.ingredients) {
    const q = i.qty * qty * (subDishOf(d, i.product) ? 1 : qtyFactor(i.product));
    const sub = subDishOf(d, i.product);
    if (sub) {
      out.push({ productId: null, dishId: sub.id, name: sub.title, amount: sub.unit === 'g' ? `${Math.round(q)} г` : dishAmount(sub.id, q), note: 'из готовки', qty: q });
      continue;
    }
    const p = PRODUCTS[i.product];
    if (!p) continue;
    const amount = fmtAmount(batchRound ? roundBatch(p, q) : q, p.unit);
    const piece = p.unit !== 'pcs' && p.piece_g && q >= p.piece_g * 0.4 ? ` (≈${frac(Math.round(q / p.piece_g * 2) / 2)} шт.)` : '';
    out.push({ productId: p.id, dishId: null, name: p.name, amount: amount + piece, note: i.note ?? p.note, qty: batchRound ? roundBatch(p, q) : q });
  }
  return out;
}

export const METHOD_LABEL: Record<string, string> = {
  'аэрогриль': 'Аэрогриль', 'электрогриль': 'Электрогриль', 'плита': 'Плита', 'без готовки': 'Без готовки',
};

export const DISH_CATEGORY_LABELS: Record<Dish['category'], string> = {
  main: 'Основные блюда', side: 'Гарниры', veg: 'Овощи и салаты', protein: 'Мясо для бутербродов',
  breakfast: 'Завтраки', snack: 'Перекусы', lunch: 'Обеды', dinner: 'Ужины', other: 'Заготовки',
};

