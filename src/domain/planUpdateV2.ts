// Версия 3.0: импорт plan_update.json по схеме 2.0.0.
// Порядок: JSON → проверка по JSON Schema → проверка ссылок (упражнения, шаблоны, рецепты, ингредиенты), инвентаря
// и гирь → командировки и болезни → резкий рост нагрузки → просмотр → подтверждение пользователем → резервная копия →
// применение целиком (при любой ошибке не применяется ничего) → можно отменить последний импорт.
// История (выполненные тренировки, подходы, вес, замеры, фото, отметки еды, покупки, готовка) не меняется никогда.
import type {
  AppData, BackupRec, ChangeLine, ChangeSummary, CookingEvent, CustomProduct, CustomRecipe, ExerciseDef, MealSlot, PatchRecord, Settings, ShoppingEvent, ShoppingItem,
  TemplateItem, TemplateVersion, TrainingPlanRec, TrainingProgram, WorkoutTemplate,
} from '../state/types';
import { EQUIPMENT_LABELS, MEAL_LABELS, MEAL_SLOTS, MUSCLE_LABELS } from '../state/types';
import type { Op } from '../state/idb';
import { addDays, diffDays, fmtShort, range, type ISODate } from '../lib/dates';
import { fmtNum } from '../lib/util';
import { validateSchema } from './jsonSchema';
import { CHANGE_TYPES_V2, CHANGE_TYPE_LABELS_V2, PLAN_UPDATE_SCHEMA, type ChangeTypeV2 } from './planSchema';
import { loadJump } from './planUpdate';
import { exerciseDefsOf, equipmentOf } from './exercises';
import { exerciseName, prescription, templateVersionFor, weightText } from './templates';
import { programList, sickOn, templateIdsOf, templateName } from './programs';
import { scheduledTraining, statusOf, baseTasksForDate } from './tasks';
import { tripList, tripOn, isRelaxDate } from './trips';
import { ADDON, PRODUCTS, dishNutrition, libDishId } from './catalog';
import { LIB, weekList, weeklyOf, cookDone, shopBought, type WeekCookItem, type WeekPlan, type WeeklySettings } from './weekly';
import { customRecipeToLib, rawQty, isBuiltinRecipe, isBuiltinProduct } from './nutrition3';
import { recipeNutrition } from './recipeCheck';
import { progressionOf, recoveryOf, remindersOf } from './settings3';
import { applyOps, dataToStores } from '../state/model';
import { weeklyReplanAll } from './weekPlanner';

export interface IssueV2 { path: string; message: string }
export interface ParsedChangeV2 {
  key: string; index: number; type: ChangeTypeV2; title: string; reason: string | null; effectiveFrom: ISODate | null;
  lines: ChangeLine[]; warnings: string[]; danger: boolean; payload: any;
}
export type ParseResultV2 =
  | { ok: true; version: 2; title: string; summary: string; schemaVersion: string; updateId: string; fileHash: string; changes: ParsedChangeV2[]; warnings: string[]; dangers: string[]; duplicateOf: PatchRecord | null }
  | { ok: false; version: 2; errors: IssueV2[] };

const MAX_FILE_CHARS = 3_000_000;

// ------------------------------------------------------------------ общие проверки

const FORBIDDEN: [RegExp, string][] = [
  [/<\s*\/?\s*[a-z!][^>]*>/i, 'HTML-разметка'],
  [/javascript\s*:/i, 'ссылка javascript:'],
  [/\b(?:https?|ftp):\/\//i, 'интернет-ссылка'],
  [/\bwww\.[a-z0-9-]+\./i, 'интернет-ссылка'],
  [/\bdata:[a-z]+\/[a-z0-9.+-]+/i, 'встроенные данные data:'],
  [/\b(?:function\s*\(|=>\s*\{|eval\s*\(|import\s*\(|require\s*\()/i, 'программный код'],
];
function scan(x: unknown, path: string, out: IssueV2[], depth = 0) {
  if (depth > 14) { out.push({ path, message: 'слишком глубокая вложенность' }); return; }
  if (typeof x === 'string') { for (const [re, what] of FORBIDDEN) if (re.test(x)) { out.push({ path, message: `${what} не допускается — файл должен содержать только данные плана` }); return; } return; }
  if (Array.isArray(x)) x.forEach((y, i) => scan(y, `${path}[${i}]`, out, depth + 1));
  else if (x && typeof x === 'object') for (const [k, y] of Object.entries(x)) scan(y, `${path}.${k}`, out, depth + 1);
}
const B = '(^|[^а-яёa-z])';
const E = '([^а-яёa-z]|$)';
/** Исключённые продукты и напитки пользователя и техника, которой нет дома. */
const EXCLUDED_FOOD: [RegExp, string][] = [
  [new RegExp(`${B}м[её]д(а|ом|у)?${E}`, 'i'), 'мёд'], [/дорад/i, 'дорада'], [/сардин/i, 'сардины'], [/скумбри/i, 'скумбрия'],
  [/алкогол/i, 'алкоголь'], [new RegExp(`${B}(вин(о|а|ом)|пив(о|а)|коньяк|водк[аиу]|ликёр|ликер|ром)${E}`, 'i'), 'алкоголь'],
  [new RegExp(`${B}кофе`, 'i'), 'кофе'], [/эспрессо|капучино|латте/i, 'кофе'], [/энергетик/i, 'энергетики'], [/лимонад|газировк|${B}кол[аы]${E}/i, 'сладкие лимонады'],
];
const NO_EQUIP: [RegExp, string][] = [[/духовк|духовом шкаф/i, 'духовки'], [/мультиварк/i, 'мультиварки'], [/пароварк/i, 'пароварки'], [/миксер/i, 'миксера'], [/блендер/i, 'блендера']];
function foodProblems(texts: string[]): string[] {
  const t = texts.join(' \n ');
  const out: string[] = [];
  for (const [re, what] of EXCLUDED_FOOD) if (re.test(t)) out.push(`содержит исключённое: ${what}`);
  for (const [re, what] of NO_EQUIP) if (re.test(t)) out.push(`нужна техника, которой нет дома: нет ${what}`);
  return [...new Set(out)];
}

/** Отпечаток содержимого файла (для защиты от повторного применения). */
export function fileHash(s: string): string {
  let h1 = 0x811c9dc5, h2 = 0x01000193;
  for (let i = 0; i < s.length; i++) { const c = s.charCodeAt(i); h1 = Math.imul(h1 ^ c, 16777619); h2 = Math.imul(h2 + c, 2246822519) ^ (h2 >>> 13); }
  return `${(h1 >>> 0).toString(16).padStart(8, '0')}${(h2 >>> 0).toString(16).padStart(8, '0')}`;
}
const canon = (x: unknown): string => (Array.isArray(x) ? `[${x.map(canon).join(',')}]` : x && typeof x === 'object' ? `{${Object.keys(x as object).sort().map((k) => `${JSON.stringify(k)}:${canon((x as any)[k])}`).join(',')}}` : JSON.stringify(x));

// ------------------------------------------------------------------ преобразования из формата файла

function toExercise(x: any, patchId: string | null, now: string): ExerciseDef {
  return {
    id: x.id, name: x.name, category: x.category, primary: x.primary_muscles, secondary: x.secondary_muscles, equipment: x.equipment,
    start: x.start_position, steps: x.steps, breathing: x.breathing, mistakes: x.mistakes, precautions: x.precautions ?? [],
    easier: x.easier, easierId: x.easier_id ?? null, harder: x.harder, harderId: x.harder_id ?? null, perSide: x.per_side ?? null,
    measure: x.measure, restSec: x.rest_sec, level: x.level, figure: null, minKgNote: x.min_kg_note ?? null, alternatives: x.alternatives ?? [],
    status: 'active', source: 'import', patchId, createdAt: now, updatedAt: now,
  };
}
const EX_FIELD: Record<string, keyof ExerciseDef> = {
  name: 'name', category: 'category', primary_muscles: 'primary', secondary_muscles: 'secondary', equipment: 'equipment', start_position: 'start', steps: 'steps',
  breathing: 'breathing', mistakes: 'mistakes', precautions: 'precautions', easier: 'easier', easier_id: 'easierId', harder: 'harder', harder_id: 'harderId',
  per_side: 'perSide', measure: 'measure', rest_sec: 'restSec', level: 'level', min_kg_note: 'minKgNote', alternatives: 'alternatives',
};
function toItem(x: any, defs: Record<string, ExerciseDef>): TemplateItem {
  const w = x.weight_kg ?? null;
  return {
    exerciseId: x.exercise_id, sets: x.sets, reps: x.reps ?? null, seconds: x.seconds ?? null, minutes: x.minutes ?? null,
    perSide: x.per_side !== undefined ? x.per_side : defs[x.exercise_id]?.perSide ?? null,
    weightKg: w != null ? [w, w] : null, kettlebellKg: w, tempo: x.tempo ?? null, pauseTopSec: x.pause_top_sec ?? null, pauseBottomSec: x.pause_bottom_sec ?? null,
    rir: x.rir ?? null, restSec: x.rest_sec ?? null,
    easier: x.easier ? { exerciseId: x.easier.exercise_id ?? null, kettlebellKg: x.easier.weight_kg ?? null, reps: x.easier.reps ?? null, seconds: x.easier.seconds ?? null, note: x.easier.note ?? null } : null,
    alternative: x.alternative ? { exerciseId: x.alternative.exercise_id, reps: x.alternative.reps ?? null, note: x.alternative.note ?? null } : null,
    condition: x.condition ?? null, note: x.note ?? null, weightNote: x.weight_note ?? null,
  };
}
function toProduct(x: any, patchId: string, now: string): CustomProduct {
  const n = x.nutrition_per_100g;
  return {
    id: x.id, name: x.name, category: x.category, unit: x.unit, pieceG: x.piece_g ?? null, nutr: { kcal: n.kcal, p: n.protein_g, f: n.fat_g, c: n.carbs_g, fiber: n.fiber_g ?? null },
    cookedFactor: x.cooked_factor ?? null, edibleRatio: x.edible_ratio ?? null, storage: x.storage, shelfDays: x.shelf_days, pack: x.pack ?? null, priceRub: x.price_rub ?? null,
    source: 'import', patchId, createdAt: now, updatedAt: now,
  };
}
function toRecipe(x: any, patchId: string, now: string): CustomRecipe {
  const n = x.nutrition_per_serving;
  return {
    id: x.id, kind: x.kind, title: x.title, servings: x.servings,
    ingredients: x.ingredients.map((i: any) => ({ p: i.product_id, q: i.qty, state: i.state, note: i.note ?? null })),
    steps: x.steps.map((s: any) => ({ t: s.text, eq: s.equipment ?? null, min: s.minutes ?? null })),
    time: { active: x.time.active_min, total: x.time.total_min },
    storage: { fridge_days: x.storage.fridge_days, freeze: x.storage.freeze, freeze_months: x.storage.freeze_months ?? null, note: x.storage.note ?? null },
    nutrition: n ? { kcal: n.kcal, p: n.protein_g, f: n.fat_g, c: n.carbs_g, fiber: n.fiber_g ?? null } : null,
    cuisine: x.cuisine ?? null, tags: x.tags ?? [], equipment: x.equipment ?? [], alternatives: x.alternatives ?? [],
    source: 'import', patchId, createdAt: now, updatedAt: now,
  };
}
const itemText = (it?: TemplateItem) => (it ? [prescription(it), weightText(it), it.tempo ? `темп ${it.tempo}` : null, it.rir != null ? `RIR ${Array.isArray(it.rir) ? it.rir.join('–') : it.rir}` : null].filter(Boolean).join(', ') : '—');

/** Подходы силовых тренировок по плану на n дней с даты (для оценки резкого роста объёма). */
function plannedStrengthSets(data: AppData, from: ISODate, days: number): number {
  let n = 0;
  for (let i = 0; i < days; i++) {
    const d = addDays(from, i);
    const s = scheduledTraining(data, d);
    if (!s || s.templateId === 'rest' || s.reason === 'trip' || s.reason === 'sick') continue;
    const t = templateVersionFor(data, s.templateId, d)?.template;
    if (t?.type === 'strength') n += t.items.filter((x) => x.minutes == null).reduce((a, x) => a + x.sets, 0);
  }
  return n;
}
function hasTrainingMarks(data: AppData, date: ISODate): boolean {
  const t = baseTasksForDate(data, date).find((x) => x.id === `train:${date}`);
  return !!data.trainingLogs[`train:${date}`] || (!!t && (!!data.taskMoves[t.id] || statusOf(data, t) !== 'planned'));
}

// ------------------------------------------------------------------ разбор

export function detectSchemaMajor(text: string): number | null {
  try {
    const root = JSON.parse(text.replace(/^\uFEFF/, '').trim().replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, ''));
    const v = typeof root?.schema_version === 'string' ? Number(root.schema_version.split('.')[0]) : NaN;
    return Number.isFinite(v) ? v : null;
  } catch { return null; }
}

export function parsePlanUpdateV2(text: string, data: AppData, today: ISODate): ParseResultV2 {
  const fail = (errors: IssueV2[]): ParseResultV2 => ({ ok: false, version: 2, errors });
  if (text.length > MAX_FILE_CHARS) return fail([{ path: 'файл', message: 'файл слишком большой (больше 3 МБ)' }]);
  let root: any;
  try { root = JSON.parse(text.replace(/^\uFEFF/, '').trim().replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '')); }
  catch (e: any) { return fail([{ path: 'файл', message: `это не JSON: ${e?.message || e}` }]); }
  // 1. только данные: без HTML, ссылок, кода
  const scanIssues: IssueV2[] = [];
  scan(root, '$', scanIssues);
  if (scanIssues.length) return fail(scanIssues);
  // 2. структура по JSON Schema
  const schemaIssues = validateSchema(PLAN_UPDATE_SCHEMA, root);
  if (schemaIssues.length) return fail(schemaIssues);

  const errors: IssueV2[] = [];
  const err = (path: string, message: string) => errors.push({ path, message });
  const hash = fileHash(canon(root));
  const updateId: string = root.update_id;
  const prev = Object.values(data.patches).filter((p) => p.status === 'applied');
  const duplicateOf = prev.find((p) => p.fileHash === hash) ?? null;
  const sameId = prev.find((p) => p.updateId === updateId && p.fileHash !== hash);
  if (sameId) err('$.update_id', `update_id «${updateId}» уже использован другим файлом (${fmtShort(sameId.importedAt.slice(0, 10))}). Дайте новому файлу новый update_id.`);

  // 3. контекст: что есть сейчас и что создаётся этим же файлом
  const changesRaw: any[] = root.changes;
  const eqNow = equipmentOf(data);
  let bells = eqNow.kettlebellsKg, items = new Set<string>(['bodyweight', 'home_support', ...eqNow.items]);
  for (const c of changesRaw) if (c.type === 'equipment_update') { if (c.kettlebells_kg) bells = [...new Set(c.kettlebells_kg as number[])].sort((a, b) => a - b); if (c.items) items = new Set(['bodyweight', 'home_support', ...c.items]); }
  const defs: Record<string, ExerciseDef> = { ...exerciseDefsOf(data) };
  const createdEx = new Set<string>();
  for (const c of changesRaw) if (c.type === 'exercise_create') { defs[c.exercise.id] ??= toExercise(c.exercise, null, ''); createdEx.add(c.exercise.id); }
  const tplIds = new Set<string>(templateIdsOf(data, { archived: true }));
  const createdTpl = new Set<string>();
  for (const c of changesRaw) if (c.type === 'workout_template_create') createdTpl.add(c.template.id);
  const recipeIds = new Set<string>(Object.keys(LIB));
  const createdRecipes: Record<string, any> = {};
  for (const c of changesRaw) if (c.type === 'recipe_create' || c.type === 'recipe_update') createdRecipes[c.recipe.id] = c.recipe;
  const productIds = new Set<string>(Object.keys(PRODUCTS));
  const createdProducts: Record<string, any> = {};
  for (const c of changesRaw) if (c.type === 'recipe_create' || c.type === 'recipe_update') for (const p of c.products ?? []) createdProducts[p.id] = p;
  const exOk = (id: string) => !!defs[id];
  const exName = (id: string) => defs[id]?.name ?? exerciseName(id);
  const tplOk = (id: string) => tplIds.has(id) || createdTpl.has(id);
  const recipeOk = (id: string) => recipeIds.has(id) || !!createdRecipes[id];
  const productOk = (id: string) => productIds.has(id) || !!createdProducts[id];
  const trips = tripList(data);

  const exEquipCheck = (id: string, path: string) => {
    const d = defs[id];
    if (!d) return;
    const miss = d.equipment.filter((e) => !items.has(e));
    if (miss.length) err(path, `для «${d.name}» нужен инвентарь, которого нет: ${miss.map((m) => EQUIPMENT_LABELS[m] ?? m).join(', ')} (добавьте equipment_update или выберите другое упражнение)`);
    if (d.status === 'archived' && !createdEx.has(id)) err(path, `упражнение «${d.name}» в архиве`);
  };
  const itemCheck = (x: any, path: string) => {
    if (!exOk(x.exercise_id)) { err(`${path}.exercise_id`, `неизвестное упражнение «${x.exercise_id}» (нет в справочнике и не создаётся этим файлом)`); return; }
    exEquipCheck(x.exercise_id, `${path}.exercise_id`);
    const d = defs[x.exercise_id];
    if (x.weight_kg != null) {
      if (!d.equipment.includes('kettlebell')) err(`${path}.weight_kg`, `«${d.name}» выполняется без гири — weight_kg должен быть null`);
      else if (!bells.includes(x.weight_kg)) err(`${path}.weight_kg`, `гири ${fmtNum(x.weight_kg)} кг нет. Доступны: ${bells.map((b) => `${fmtNum(b)} кг`).join(', ')}`);
    }
    if (x.easier?.exercise_id && !exOk(x.easier.exercise_id)) err(`${path}.easier.exercise_id`, `неизвестное упражнение «${x.easier.exercise_id}»`);
    if (x.easier?.weight_kg != null && !bells.includes(x.easier.weight_kg)) err(`${path}.easier.weight_kg`, `гири ${fmtNum(x.easier.weight_kg)} кг нет`);
    if (x.alternative && !exOk(x.alternative.exercise_id)) err(`${path}.alternative.exercise_id`, `неизвестное упражнение «${x.alternative.exercise_id}»`);
    if (x.reps == null && x.seconds == null && x.minutes == null) err(path, 'укажите reps, seconds или minutes');
  };
  const clamp = (d: ISODate, warnings: string[], what: string): ISODate => {
    if (d >= today) return d;
    warnings.push(`${what}: дата ${fmtShort(d)} уже прошла — действует с сегодняшнего дня (${fmtShort(today)}). Прошлое не меняется.`);
    return today;
  };

  const out: ParsedChangeV2[] = [];
  const fileWarnings: string[] = [];
  const seen = new Map<string, number>();
  changesRaw.forEach((c, i) => {
    const path = `$.changes[${i}]`;
    const type = c.type as ChangeTypeV2;
    const warnings: string[] = [];
    const lines: ChangeLine[] = [];
    let danger = false;
    let title = CHANGE_TYPE_LABELS_V2[type];
    let effectiveFrom: ISODate | null = null;
    let payload: any = null;
    const once = (k: string) => { if (seen.has(k)) err(path, `то же самое уже меняется в изменении №${seen.get(k)! + 1} — объедините их`); seen.set(k, i); };
    switch (type) {
      case 'exercise_create': {
        const x = c.exercise;
        once(`ex:${x.id}`);
        const cur = exerciseDefsOf(data)[x.id];
        if (cur) { err(`${path}.exercise.id`, `упражнение «${x.id}» уже есть («${cur.name}») — для изменений используйте exercise_update`); break; }
        if (!x.primary_muscles.length && ['strength', 'core', 'isometric'].includes(x.category)) err(`${path}.exercise.primary_muscles`, 'для силового упражнения укажите основные мышцы');
        for (const k of ['harder_id', 'easier_id'] as const) if (x[k] && !exOk(x[k])) err(`${path}.exercise.${k}`, `неизвестное упражнение «${x[k]}»`);
        (x.alternatives ?? []).forEach((a: string, j: number) => { if (!exOk(a)) err(`${path}.exercise.alternatives[${j}]`, `неизвестное упражнение «${a}»`); });
        exEquipCheck(x.id, `${path}.exercise.equipment`);
        title = `Новое упражнение: ${x.name}`;
        lines.push({ label: 'Мышцы', before: '—', after: [x.primary_muscles.map((m: string) => MUSCLE_LABELS[m as keyof typeof MUSCLE_LABELS]).join(', '), x.secondary_muscles.length ? `косвенно: ${x.secondary_muscles.map((m: string) => MUSCLE_LABELS[m as keyof typeof MUSCLE_LABELS]).join(', ')}` : null].filter(Boolean).join('; ') });
        lines.push({ label: 'Инвентарь', before: '—', after: x.equipment.map((e: string) => EQUIPMENT_LABELS[e] ?? e).join(', ') });
        warnings.push('В программу само не добавляется — только если его включает шаблон в этом же или следующем файле.');
        payload = { exercise: x };
        break;
      }
      case 'exercise_update': {
        once(`ex:${c.exercise_id}`);
        const cur = exerciseDefsOf(data)[c.exercise_id];
        if (!cur) { err(`${path}.exercise_id`, `упражнение «${c.exercise_id}» не найдено`); break; }
        const unknown = Object.keys(c.fields).filter((k) => !EX_FIELD[k]);
        if (unknown.length) { err(`${path}.fields`, `неизвестные поля: ${unknown.join(', ')}. Допустимо: ${Object.keys(EX_FIELD).join(', ')}`); break; }
        if (!Object.keys(c.fields).length) { err(`${path}.fields`, 'нет изменений'); break; }
        const probe = validateSchema({ ...PLAN_UPDATE_SCHEMA, $ref: '#/$defs/exercise' } as any, { ...Object.fromEntries(Object.entries(EX_FIELD).map(([k, v]) => [k, (cur as any)[v] ?? null])), id: cur.id, primary_muscles: cur.primary, secondary_muscles: cur.secondary, start_position: cur.start, easier_id: cur.easierId ?? null, harder_id: cur.harderId ?? null, per_side: cur.perSide, rest_sec: cur.restSec, min_kg_note: cur.minKgNote ?? null, alternatives: cur.alternatives ?? [], ...c.fields });
        for (const p of probe) err(`${path}.fields${p.path.slice(1)}`, p.message);
        title = `Изменение упражнения: ${cur.name}`;
        for (const k of Object.keys(c.fields)) lines.push({ label: k, before: String(JSON.stringify((cur as any)[EX_FIELD[k]]) ?? '—').slice(0, 80), after: JSON.stringify(c.fields[k]).slice(0, 80) });
        payload = { id: c.exercise_id, fields: c.fields };
        break;
      }
      case 'exercise_archive': {
        once(`ex:${c.exercise_id}`);
        const cur = exerciseDefsOf(data)[c.exercise_id];
        if (!cur) { err(`${path}.exercise_id`, `упражнение «${c.exercise_id}» не найдено`); break; }
        const archived = c.archived !== false;
        title = `${archived ? 'В архив' : 'Из архива'}: ${cur.name}`;
        lines.push({ label: cur.name, before: cur.status === 'archived' ? 'в архиве' : 'активно', after: archived ? 'в архиве (история сохраняется)' : 'активно' });
        // упражнение в будущих шаблонах — предупредить
        const uses = templateIdsOf(data, { date: today }).filter((t) => templateVersionFor(data, t, today)?.template.items.some((it) => it.exerciseId === c.exercise_id));
        if (archived && uses.length) warnings.push(`Упражнение есть в шаблонах: ${uses.map((t) => templateName(data, t)).join(', ')}. Оно останется в них, пока шаблон не изменят.`);
        payload = { id: c.exercise_id, archived };
        break;
      }
      case 'workout_template_create': {
        const t = c.template;
        once(`tpl:${t.id}`);
        if (tplIds.has(t.id)) { err(`${path}.template.id`, `шаблон «${t.id}» уже есть — для изменений используйте workout_template_update`); break; }
        t.items.forEach((x: any, j: number) => itemCheck(x, `${path}.template.items[${j}]`));
        effectiveFrom = clamp(c.effective_from, warnings, 'Шаблон');
        title = `Новый шаблон: ${t.name}`;
        const its = t.items.map((x: any) => toItem(x, defs));
        for (const it of its) {
          const j = loadJump(undefined, it);
          if (j) { danger = true; warnings.push(`${exName(it.exerciseId)}: ${j}.`); }
          lines.push({ label: exName(it.exerciseId) || it.exerciseId, before: '—', after: itemText(it), danger: !!loadJump(undefined, it) });
        }
        warnings.push('Шаблон сам в расписание не попадает: его назначает программа или тренировка на дату.');
        payload = { template: { id: t.id, name: t.name, type: t.template_type, durationMin: t.duration_min ?? null, restSec: t.rest_sec ?? null, description: t.description ?? '', items: its } as WorkoutTemplate, effectiveFrom };
        break;
      }
      case 'workout_template_update': {
        once(`tpl:${c.template_id}:${c.effective_from}`);
        if (!tplOk(c.template_id)) { err(`${path}.template_id`, `шаблон «${c.template_id}» не найден`); break; }
        if (c.items && c.item_updates) { err(path, 'укажите либо items, либо item_updates'); break; }
        effectiveFrom = clamp(c.effective_from, warnings, 'Шаблон');
        const created = changesRaw.find((x) => x.type === 'workout_template_create' && x.template.id === c.template_id)?.template;
        const cur: WorkoutTemplate | null = templateVersionFor(data, c.template_id, effectiveFrom)?.template
          ?? (created ? { id: created.id, name: created.name, type: created.template_type, durationMin: created.duration_min ?? null, restSec: created.rest_sec ?? null, description: created.description ?? '', items: created.items.map((x: any) => toItem(x, defs)) } : null);
        if (!cur) { err(`${path}.template_id`, `шаблон «${c.template_id}» не действует на ${fmtShort(effectiveFrom)}`); break; }
        let next: TemplateItem[] = cur.items.map((x) => ({ ...x }));
        if (c.items) { c.items.forEach((x: any, j: number) => itemCheck(x, `${path}.items[${j}]`)); next = c.items.map((x: any) => toItem(x, defs)); }
        if (c.item_updates) {
          c.item_updates.forEach((u: any, j: number) => {
            const occ = u.occurrence ?? 1;
            let n = 0;
            const idx = next.findIndex((it) => it.exerciseId === u.exercise_id && ++n === occ);
            if (idx < 0) { err(`${path}.item_updates[${j}].exercise_id`, `в шаблоне «${cur.name}» нет упражнения «${u.exercise_id}»${occ > 1 ? ` (вхождение ${occ})` : ''}`); return; }
            const merged: any = { exercise_id: u.exercise_id, sets: next[idx].sets, reps: next[idx].reps ?? null, seconds: next[idx].seconds ?? null, minutes: next[idx].minutes ?? null, weight_kg: next[idx].kettlebellKg ?? null };
            for (const [k, v] of Object.entries(u)) if (k !== 'occurrence') merged[k] = v;
            itemCheck(merged, `${path}.item_updates[${j}]`);
            const base = next[idx];
            const conv = toItem({ ...merged, per_side: base.perSide }, defs);
            next[idx] = { ...base, ...Object.fromEntries(Object.entries(conv).filter(([k]) => {
              const map: Record<string, string> = { sets: 'sets', reps: 'reps', seconds: 'seconds', minutes: 'minutes', kettlebellKg: 'weight_kg', weightKg: 'weight_kg', tempo: 'tempo', pauseTopSec: 'pause_top_sec', pauseBottomSec: 'pause_bottom_sec', rir: 'rir', restSec: 'rest_sec', note: 'note' };
              return map[k] && map[k] in u;
            })) };
          });
        }
        title = `${c.name ?? cur.name}: изменения с ${fmtShort(effectiveFrom)}`;
        const used = new Set<number>();
        for (const it of next) {
          const bi = cur.items.findIndex((b, j) => !used.has(j) && b.exerciseId === it.exerciseId);
          const before = bi >= 0 ? cur.items[bi] : undefined;
          if (bi >= 0) used.add(bi);
          const jump = loadJump(before, it);
          if (itemText(before) === itemText(it) && !jump) continue;
          if (jump) { danger = true; warnings.push(`${exName(it.exerciseId)}: резкий рост нагрузки (${jump}).`); }
          lines.push({ label: exName(it.exerciseId), before: before ? itemText(before) : 'нет в шаблоне', after: itemText(it), danger: !!jump });
        }
        cur.items.forEach((b, j) => { if (!used.has(j)) lines.push({ label: exName(b.exerciseId), before: itemText(b), after: 'убрано' }); });
        const sb = cur.items.reduce((s, x) => s + x.sets, 0), sa = next.reduce((s, x) => s + x.sets, 0);
        if (sa > sb * 1.5 && sa - sb >= 4) { danger = true; warnings.push(`Подходов за тренировку: ${sb} → ${sa} — резкий рост объёма.`); }
        if (c.name && c.name !== cur.name) lines.unshift({ label: 'Название', before: cur.name, after: c.name });
        if (!lines.length) warnings.push('Шаблон совпадает с текущим — изменений нет.');
        payload = { template: { ...cur, name: c.name ?? cur.name, type: c.template_type ?? cur.type, description: c.description ?? cur.description, restSec: c.rest_sec !== undefined ? c.rest_sec : cur.restSec, durationMin: c.duration_min !== undefined ? c.duration_min : cur.durationMin, items: next, archived: false }, effectiveFrom };
        break;
      }
      case 'workout_template_archive': {
        if (!tplOk(c.template_id)) { err(`${path}.template_id`, `шаблон «${c.template_id}» не найден`); break; }
        effectiveFrom = clamp(c.effective_from, warnings, 'Шаблон');
        const cur = templateVersionFor(data, c.template_id, effectiveFrom)?.template;
        if (!cur) { err(`${path}.template_id`, `шаблон «${c.template_id}» не действует на ${fmtShort(effectiveFrom)}`); break; }
        const archived = c.archived !== false;
        title = `${archived ? 'В архив' : 'Из архива'}: ${cur.name}`;
        lines.push({ label: cur.name, before: cur.archived ? 'в архиве' : 'используется', after: archived ? `в архиве с ${fmtShort(effectiveFrom)}` : 'используется' });
        const inUse = programList(data).filter((p) => (p.to == null || p.to >= effectiveFrom!) && (p.schedule.some((s) => s.templateId === c.template_id) || p.rotation.includes(c.template_id)));
        if (archived && inUse.length) warnings.push(`Шаблон есть в программах: ${inUse.map((p) => p.name).join(', ')} — в них он останется, пока программу не изменят.`);
        payload = { template: { ...cur, archived }, effectiveFrom };
        break;
      }
      case 'calendar_training': {
        const days: { date: ISODate; templateId: string; time: string | null; label: string | null; note: string | null }[] = [];
        const dup = new Set<string>();
        c.days.forEach((d: any, j: number) => {
          const p = `${path}.days[${j}]`;
          if (dup.has(d.date)) { err(`${p}.date`, `${fmtShort(d.date)} указан дважды`); return; }
          dup.add(d.date);
          if (!['rest', 'program'].includes(d.template_id) && !tplOk(d.template_id)) { err(`${p}.template_id`, `шаблон «${d.template_id}» не найден`); return; }
          if (d.date < today) { warnings.push(`${fmtShort(d.date)} — дата прошла, не меняем.`); return; }
          if (hasTrainingMarks(data, d.date)) { warnings.push(`${fmtShort(d.date)} — по тренировке уже есть отметки, день не меняем.`); return; }
          if (tripOn(trips, d.date) && d.template_id !== 'rest') { warnings.push(`${fmtShort(d.date)} — командировка: тренировка не назначается (плановый отдых, без переноса на другие дни).`); return; }
          if (sickOn(data, d.date)) warnings.push(`${fmtShort(d.date)} — отмечена болезнь: тренировки на паузе.`);
          days.push({ date: d.date, templateId: d.template_id, time: d.time ?? null, label: d.label ?? null, note: d.note ?? null });
        });
        days.sort((a, b) => a.date.localeCompare(b.date));
        for (const d of days) {
          const s = scheduledTraining(data, d.date);
          const before = s ? (s.templateId === 'rest' ? 'отдых' : s.label) : 'отдых';
          const after = d.templateId === 'program' ? 'по программе / расписанию' : d.templateId === 'rest' ? 'отдых' : `${createdTpl.has(d.templateId) ? changesRaw.find((x) => x.type === 'workout_template_create' && x.template.id === d.templateId)?.template.name : templateName(data, d.templateId, d.date)}${d.time ? `, ${d.time}` : ''}`;
          lines.push({ label: fmtShort(d.date), before, after });
        }
        title = `Тренировки по датам: ${days.length} дн.`;
        effectiveFrom = days[0]?.date ?? null;
        payload = { days };
        break;
      }
      case 'training_program': {
        const p = c.program;
        once(`prog:${p.id}`);
        const cur = data.programs?.[p.id] ?? null;
        p.schedule.forEach((s: any, j: number) => { if (s.template_id !== 'rotation' && !tplOk(s.template_id)) err(`${path}.program.schedule[${j}].template_id`, `шаблон «${s.template_id}» не найден`); });
        p.rotation?.forEach((t: string, j: number) => { if (!tplOk(t)) err(`${path}.program.rotation[${j}]`, `шаблон «${t}» не найден`); });
        if (p.schedule.some((s: any) => s.template_id === 'rotation') && !(p.rotation ?? []).length) err(`${path}.program.rotation`, 'в расписании есть «rotation», но очередь шаблонов пуста');
        const wds = p.schedule.map((s: any) => s.weekday);
        if (new Set(wds).size !== wds.length) err(`${path}.program.schedule`, 'день недели указан дважды');
        if (p.to && p.to < p.from) err(`${path}.program.to`, 'дата окончания раньше даты начала');
        let from = p.from as ISODate;
        if (!cur || cur.from !== from) from = clamp(from, warnings, 'Программа');
        effectiveFrom = from;
        const archived = c.archived === true;
        title = `${archived ? 'В архив: ' : ''}Программа «${p.name}»: ${fmtShort(from)} — ${p.to ? fmtShort(p.to) : 'без даты окончания'}`;
        const WD = ['пн', 'вт', 'ср', 'чт', 'пт', 'сб', 'вс'];
        const nameOf = (t: string) => (t === 'rotation' ? `по очереди (${(p.rotation ?? []).map((r: string) => (createdTpl.has(r) ? changesRaw.find((x) => x.type === 'workout_template_create' && x.template.id === r)?.template.name : templateName(data, r))).join(' → ')})` : createdTpl.has(t) ? changesRaw.find((x) => x.type === 'workout_template_create' && x.template.id === t)?.template.name : templateName(data, t));
        for (let wd = 1; wd <= 7; wd++) {
          const a = p.schedule.find((s: any) => s.weekday === wd), b = cur?.schedule.find((s) => s.weekday === wd);
          const after = a ? `${nameOf(a.template_id)}${a.time ? `, ${a.time}` : ''}` : 'отдых';
          const before = cur ? (b ? `${b.templateId === 'rotation' ? 'по очереди' : templateName(data, b.templateId)}${b.time ? `, ${b.time}` : ''}` : 'отдых') : '—';
          if (before !== after) lines.push({ label: WD[wd - 1], before, after });
        }
        const end = p.to ?? addDays(from, 90);
        const tripDays = range(from, end > addDays(from, 365) ? addDays(from, 365) : end).filter((d) => tripOn(trips, d));
        if (tripDays.length) warnings.push(`В период программы — дни командировок (${tripDays.length}): это плановый отдых, тренировки не переносятся и не удваиваются; очередь шаблонов не сдвигается.`);
        const overlap = programList(data).filter((x) => x.id !== p.id && x.from <= end && (x.to == null || x.to >= from));
        if (overlap.length) warnings.push(`Пересекается с программами: ${overlap.map((x) => `«${x.name}»`).join(', ')} — в общие дни действует программа, начавшаяся позже.`);
        payload = { program: { id: p.id, name: p.name, from, to: p.to ?? null, schedule: p.schedule.map((s: any) => ({ weekday: s.weekday, templateId: s.template_id, time: s.time ?? null })), rotation: p.rotation ?? [], note: p.note ?? null, status: archived ? 'archived' : 'active' } };
        break;
      }
      case 'progression_rule': {
        once('progression');
        const cur = progressionOf(data.settings);
        const map: Record<string, keyof typeof cur> = { easy_streak: 'easyStreak', rep_step: 'repStep', hold_step_sec: 'holdStepSec', max_sets: 'maxSets', reps_before_kg_up: 'repsBeforeKgUp', break_days: 'breakDays' };
        const next = { ...cur };
        for (const [k, v] of Object.entries(c.rules)) { (next as any)[map[k]] = v; if ((cur as any)[map[k]] !== v) lines.push({ label: k, before: String((cur as any)[map[k]]), after: String(v) }); }
        if (next.repStep > 1 || next.easyStreak < 2) { danger = true; warnings.push('Прогрессия ускоряется (меньше тренировок до повышения или шаг больше 1 повтора).'); }
        payload = { progression: next };
        break;
      }
      case 'recovery_plan': {
        once('recovery');
        const cur = recoveryOf(data.settings);
        const next = { ...cur };
        if (c.recovery) {
          const map: Record<string, keyof typeof cur> = { adaptation_days: 'adaptationDays', sets_factor: 'setsFactor', lighter_kettlebell: 'lighterKettlebell' };
          for (const [k, v] of Object.entries(c.recovery)) { (next as any)[map[k]] = v; if ((cur as any)[map[k]] !== v) lines.push({ label: k, before: String((cur as any)[map[k]]), after: String(v) }); }
        }
        let adaptation: { from: ISODate; to: ISODate; reason: string } | null = null;
        if (c.adaptation) {
          const from = clamp(c.adaptation.from, warnings, 'Адаптационная неделя');
          adaptation = { from, to: addDays(from, next.adaptationDays - 1), reason: c.adaptation.reason };
          lines.push({ label: 'Адаптационная неделя', before: '—', after: `${fmtShort(adaptation.from)} — ${fmtShort(adaptation.to)} (${adaptation.reason})` });
          if (range(adaptation.from, adaptation.to).some((d) => tripOn(trips, d))) warnings.push('Адаптационная неделя пересекается с командировкой — в дни поездки тренировок нет.');
        }
        payload = { recovery: next, adaptation };
        break;
      }
      case 'meal_plan': {
        once('meal_plan');
        const ws = weeklyOf(data);
        if (!ws) { err(path, 'недельный цикл питания выключен — меню 2.0.0 применить некуда (включите «Недельный цикл» в настройках)'); break; }
        const weeks: WeekPlan[] = [];
        const replaced: string[] = [];
        const allDates = new Set<string>();
        c.weeks.forEach((w: any, wi: number) => {
          const p = `${path}.weeks[${wi}]`;
          const meals: WeekPlan['meals'] = {};
          const uses = new Map<string, WeekCookItem>();
          if (w.cook_date && w.cook_date < today) err(`${p}.cook_date`, `день готовки ${fmtShort(w.cook_date)} уже прошёл`);
          if (w.shop_date && w.cook_date && w.shop_date > w.cook_date) err(`${p}.shop_date`, 'закупка позже готовки');
          if (w.cook_date && tripOn(trips, w.cook_date)) err(`${p}.cook_date`, `${fmtShort(w.cook_date)} — день командировки, готовить дома нельзя`);
          w.days.forEach((d: any, di: number) => {
            const dp = `${p}.days[${di}]`;
            if (allDates.has(d.date)) { err(`${dp}.date`, `${fmtShort(d.date)} указан дважды`); return; }
            allDates.add(d.date);
            if (d.date < today) { warnings.push(`${fmtShort(d.date)} — дата прошла, меню не меняем.`); return; }
            if (MEAL_SLOTS.some((s) => { const st = data.taskStatus[`meal:${d.date}:${s}`]?.status; return !!st && st !== 'planned'; })) { warnings.push(`${fmtShort(d.date)} — уже есть отметки о еде, день не меняем.`); return; }
            if (tripOn(trips, d.date)) { warnings.push(`${fmtShort(d.date)} — командировка: питание по командировочному режиму, домашнее меню на этот день не используется.`); return; }
            if (isRelaxDate(data.settings, d.date) || d.relax_day) { warnings.push(`${fmtShort(d.date)} — релакс-день сохраняется, меню на него не ставится.`); return; }
            for (const s of MEAL_SLOTS) {
              const m = d.meals?.[s];
              if (!m) continue;
              const mp = `${dp}.meals.${s}`;
              if (m.recipe_id && !recipeOk(m.recipe_id)) { err(`${mp}.recipe_id`, `рецепт «${m.recipe_id}» не найден (нет в библиотеке и не создаётся этим файлом)`); continue; }
              if (!m.recipe_id && !m.title) { err(mp, 'нужен recipe_id или title'); continue; }
              (m.add ?? []).forEach((a: string, ai: number) => { if (!ADDON[a]) err(`${mp}.add[${ai}]`, `неизвестная добавка «${a}». Допустимо: ${Object.keys(ADDON).join(', ')}`); });
              const kind = m.recipe_id ? (LIB[m.recipe_id]?.kind ?? createdRecipes[m.recipe_id]?.kind) : null;
              if (kind && ((s === 'breakfast') !== (kind === 'breakfast')) && !(s === 'snack' && kind !== 'main')) warnings.push(`${fmtShort(d.date)} · ${MEAL_LABELS[s]}: «${m.recipe_id}» — рецепт другого типа (${kind}).`);
              const src: 'cook' | 'fresh' | 'stock' = m.src ?? (kind === 'main' && w.cook_date ? 'cook' : m.recipe_id ? 'fresh' : 'stock');
              if (src === 'cook') {
                if (!w.cook_date) { err(`${mp}.src`, 'src "cook" требует cook_date у недели'); continue; }
                if (d.date < w.cook_date) { err(`${mp}.src`, `порция из готовки ${fmtShort(w.cook_date)} не может быть съедена раньше`); continue; }
                if (!m.recipe_id) { err(mp, 'для src "cook" нужен recipe_id'); continue; }
                const st = LIB[m.recipe_id]?.storage ?? (createdRecipes[m.recipe_id] ? { fridge_days: createdRecipes[m.recipe_id].storage.fridge_days, freeze: createdRecipes[m.recipe_id].storage.freeze } : { fridge_days: 3, freeze: false });
                const dd = diffDays(d.date, w.cook_date);
                const storage: 'fridge' | 'freeze' = dd <= Math.min(3, st.fridge_days) ? 'fridge' : 'freeze';
                if (storage === 'freeze' && !st.freeze) { err(`${mp}`, `«${m.recipe_id}» нельзя замораживать, а до ${fmtShort(d.date)} — ${dd} дн. после готовки (в холодильнике до ${Math.min(3, st.fridge_days)} сут.)`); continue; }
                const ci: WeekCookItem = uses.get(m.recipe_id) ?? { r: m.recipe_id, servings: 0, uses: [] };
                ci.uses.push({ date: d.date, slot: s, storage, thawOn: storage === 'freeze' ? addDays(d.date, -1) : null });
                ci.servings++;
                uses.set(m.recipe_id, ci);
              }
              (meals[d.date] ??= {})[s] = { r: m.recipe_id ?? '', src, ...(m.title ? { title: m.title } : {}), ...(m.note ? { note: m.note } : {}), ...(m.add?.length ? { add: m.add } : {}) };
            }
          });
          if (!Object.keys(meals).length) return;
          const dates = Object.keys(meals).sort();
          const id = `imp-${updateId.replace(/[^A-Za-z0-9_-]/g, '')}-${wi + 1}`;
          weeks.push({
            id, title: w.title ?? `Меню ${fmtShort(dates[0])}–${fmtShort(dates[dates.length - 1])}`, cookDate: w.cook_date ?? null, cookTime: w.cook_time ?? ws.cookTime, shopDate: w.shop_date ?? null,
            status: 'approved', approvedAt: null, source: 'import', meals, cook: [...uses.values()], stockConfirmedAt: null, notes: [], problems: [], createdAt: '', patchId: null,
          });
        });
        // пересечения с неделями приложения
        const keep: Record<string, WeekPlan> = {};
        for (const w of weekList(ws)) {
          const overlap = Object.keys(w.meals).filter((d) => allDates.has(d) && d >= today);
          if (!overlap.length) { keep[w.id] = w; continue; }
          const marks = cookDone(data, w) || shopBought(data, w) || !!w.stockConfirmedAt || Object.entries(w.meals).some(([d, sl]) => Object.keys(sl).some((s) => { const st = data.taskStatus[`meal:${d}:${s}`]?.status; return !!st && st !== 'planned'; }));
          if (marks) { err(path, `меню пересекается с неделей «${w.title}» (${overlap.map(fmtShort).join(', ')}), по которой уже есть отметки, подтверждённые запасы или покупки. Начните меню после ${fmtShort(Object.keys(w.meals).sort().slice(-1)[0])}.`); continue; }
          if (w.status === 'approved') { danger = true; warnings.push(`Заменяется утверждённая неделя «${w.title}» (без отметок): ${overlap.map(fmtShort).join(', ')}.`); }
          else warnings.push(`Черновик «${w.title}» заменяется новым меню.`);
          replaced.push(w.id);
        }
        for (const w of weeks) for (const [d, sl] of Object.entries(w.meals).sort()) for (const s of MEAL_SLOTS) {
          const m = sl[s];
          if (!m) continue;
          const name = m.r ? (LIB[m.r]?.title ?? createdRecipes[m.r]?.title ?? m.r) : m.title ?? '—';
          lines.push({ label: `${fmtShort(d)} · ${MEAL_LABELS[s]}`, before: data.planDays[d]?.meals?.[s] ?? 'нет плана', after: `${name}${m.add?.length ? ` + ${m.add.map((a) => ADDON[a]?.title.toLowerCase()).join(', ')}` : ''}` });
        }
        for (const w of weeks) if (w.cookDate) lines.push({ label: `Готовка ${fmtShort(w.cookDate)}`, before: '—', after: w.cook.map((ci) => `${LIB[ci.r]?.title ?? createdRecipes[ci.r]?.title ?? ci.r} × ${ci.servings}`).join(', ') || 'нет' });
        if (weeks.length) warnings.push('Закупка новых недель считается после подтверждения фактических остатков в разделе «Неделя».');
        title = `Меню: ${allDates.size} дн., недель: ${weeks.length}`;
        effectiveFrom = [...allDates].sort()[0] ?? null;
        payload = { weeks, replaced, tripGuide: c.trip_nutrition_guide ?? null };
        break;
      }
      case 'recipe_create':
      case 'recipe_update': {
        const r = c.recipe;
        once(`recipe:${r.id}`);
        if (type === 'recipe_update' && c.recipe_id !== r.id) { err(`${path}.recipe.id`, 'id рецепта должен совпадать с recipe_id'); break; }
        const exists = recipeIds.has(r.id);
        if (type === 'recipe_create' && exists) { err(`${path}.recipe.id`, `рецепт «${r.id}» уже есть — используйте recipe_update`); break; }
        if (type === 'recipe_update' && !exists) { err(`${path}.recipe_id`, `рецепт «${r.id}» не найден`); break; }
        if (type === 'recipe_update' && isBuiltinRecipe(r.id)) { err(`${path}.recipe_id`, 'встроенный рецепт библиотеки менять нельзя — создайте новый с другим id'); break; }
        for (const p of c.products ?? []) {
          if (productIds.has(p.id) && isBuiltinProduct(p.id)) err(`${path}.products`, `ингредиент «${p.id}» уже есть в каталоге — используйте его id`);
          const fp = foodProblems([p.name]);
          for (const x of fp) err(`${path}.products`, `«${p.name}»: ${x}`);
        }
        const customAll: Record<string, CustomProduct> = { ...(data.customProducts ?? {}) };
        for (const p of Object.values(createdProducts)) customAll[p.id] = toProduct(p, '', '');
        r.ingredients.forEach((ing: any, j: number) => {
          if (!productOk(ing.product_id)) { err(`${path}.recipe.ingredients[${j}].product_id`, `ингредиент «${ing.product_id}» не найден — добавьте его в products этого изменения`); return; }
          if (ing.state === 'cooked' && rawQty(ing.product_id, ing.qty, 'cooked', customAll) == null) err(`${path}.recipe.ingredients[${j}]`, `для «${ing.product_id}» неизвестен коэффициент готовой массы — укажите массу в сыром виде (state: "raw") или cooked_factor у продукта`);
        });
        const fp = foodProblems([r.title, ...r.steps.map((s: any) => s.text), ...r.ingredients.map((i: any) => PRODUCTS[i.product_id]?.name ?? createdProducts[i.product_id]?.name ?? '')]);
        for (const x of fp) err(`${path}.recipe`, `«${r.title}»: ${x}`);
        title = `${type === 'recipe_create' ? 'Новый рецепт' : 'Изменение рецепта'}: ${r.title}`;
        if (!errors.length) {
          const cr = toRecipe(r, '', '');
          const lib = customRecipeToLib(cr, customAll);
          const prods = { ...PRODUCTS };
          for (const p of Object.values(customAll)) if (!prods[p.id]) prods[p.id] = { id: p.id, name: p.name, category: p.category, unit: p.unit, nutr: { kcal: p.nutr.kcal, p: p.nutr.p, f: p.nutr.f, c: p.nutr.c }, nutr_src: 'ref', price: 0, pack: { size: 1, label: '' }, shelf_days: p.shelfDays, storage: p.storage, freezable: true, edible_ratio: p.edibleRatio ?? 1, piece_g: p.pieceG ?? null, piece_label: null, note: null, pantry: false };
          const n = recipeNutrition(lib, prods);
          lines.push({ label: 'На порцию (по ингредиентам)', before: '—', after: `${Math.round(n.kcal)} ккал, Б ${Math.round(n.p)} / Ж ${Math.round(n.f)} / У ${Math.round(n.c)}` });
          lines.push({ label: 'Порций / время', before: '—', after: `${r.servings} порц., ${r.time.active_min} мин активно, ${r.time.total_min} мин всего` });
          lines.push({ label: 'Хранение', before: '—', after: `холодильник ${r.storage.fridge_days} сут.${r.storage.freeze ? `, морозилка ${r.storage.freeze_months ?? '—'} мес.` : ', не замораживать'}` });
          if (r.nutrition_per_serving && n.kcal > 0 && Math.abs(r.nutrition_per_serving.kcal - n.kcal) / n.kcal > 0.2) warnings.push(`Заявлено ${r.nutrition_per_serving.kcal} ккал на порцию, по ингредиентам — ${Math.round(n.kcal)}. В приложении используется расчёт по ингредиентам.`);
          const cooked = r.ingredients.filter((i: any) => i.state === 'cooked');
          if (cooked.length) warnings.push(`Готовая масса пересчитана в сырую для закупки: ${cooked.map((i: any) => `${i.product_id} ${i.qty} г → ${rawQty(i.product_id, i.qty, 'cooked', customAll)} г`).join(', ')}.`);
        }
        warnings.push('Рецепт попадёт в библиотеку; в автоматический подбор меню свои рецепты не включаются — их ставит меню из файла или вы вручную.');
        payload = { recipe: r, products: c.products ?? [] };
        break;
      }
      case 'meal_prep_event': {
        const events: any[] = [];
        c.events.forEach((e: any, j: number) => {
          const p = `${path}.events[${j}]`;
          const action = e.action ?? 'upsert';
          const dishes = (e.dishes ?? []).map((d: any) => (typeof d === 'string' ? { text: d, recipeIds: [] } : { text: d.text, recipeIds: d.recipe_ids ?? [] }));
          dishes.forEach((d: any, k: number) => d.recipeIds.forEach((rid: string) => { if (!recipeOk(rid)) err(`${p}.dishes[${k}]`, `рецепт «${rid}» не найден`); }));
          if (action === 'upsert' && !dishes.length) err(`${p}.dishes`, 'нужен хотя бы один пункт');
          if (e.date < today) { warnings.push(`${fmtShort(e.date)} — дата прошла, готовку не меняем.`); return; }
          if (tripOn(trips, e.date)) err(`${p}.date`, `${fmtShort(e.date)} — командировка, готовки дома нет`);
          events.push({ date: e.date, action, dishes, forDates: e.for_dates ?? [], forText: e.for_days_text ?? null, storage: e.storage ?? null, title: e.title ?? null });
          lines.push({ label: `Готовка ${fmtShort(e.date)}`, before: Object.values(data.cookingEvents).filter((x) => x.date === e.date && x.eventType === 'meal_prep').map((x) => x.dishes.map((d) => d.text).join(', ')).join('; ') || 'нет', after: action === 'remove' ? 'отменена' : dishes.map((d: any) => d.text).join(', ') });
        });
        title = `Готовка: ${events.length}`;
        payload = { events };
        break;
      }
      case 'shopping_event': {
        const events: any[] = [];
        c.events.forEach((e: any, j: number) => {
          const p = `${path}.events[${j}]`;
          const action = e.action ?? 'upsert';
          if (action === 'upsert' && !(e.items ?? []).length) err(`${p}.items`, 'нужен хотя бы один товар');
          const fp = foodProblems((e.items ?? []).map((it: any) => it.name));
          for (const x of fp) err(`${p}.items`, x);
          if (e.date < today) { warnings.push(`${fmtShort(e.date)} — дата прошла, закупку не меняем.`); return; }
          const items: ShoppingItem[] = (e.items ?? []).map((it: any, k: number) => ({ itemId: `i${String(k + 1).padStart(3, '0')}`, category: it.category || 'Прочее', name: it.name, unit: it.unit, qty: it.qty, pricePerUnit: it.price_per_unit_rub ?? null, priceEstimate: it.price_estimate_rub ?? (it.price_per_unit_rub != null ? Math.round(it.price_per_unit_rub * it.qty * 100) / 100 : null), note: it.note ?? null }));
          events.push({ date: e.date, action, title: e.title ?? null, forText: e.for_dates_text ?? null, items });
          const total = items.reduce((s, it) => s + (it.priceEstimate ?? 0), 0);
          lines.push({ label: `Закупка ${fmtShort(e.date)}`, before: Object.values(data.shoppingEvents).filter((x) => x.date === e.date).map((x) => `${x.title}: ${x.items.length} поз.`).join('; ') || 'нет', after: action === 'remove' ? 'отменена' : `${items.length} поз., ориентир ${Math.round(total).toLocaleString('ru-RU')} ₽` });
        });
        warnings.push('Цены — ориентир; наличие и доставка не проверяются.');
        title = `Закупки: ${events.length}`;
        payload = { events };
        break;
      }
      case 'nutrition_targets': {
        once('nutrition_targets');
        const cur = data.settings.nutritionTargets;
        const kcal0 = cur?.kcal ?? data.settings.goals.kcalReference;
        if (c.kcal < 1800 || Math.abs(c.kcal - kcal0) > 300) { danger = true; warnings.push(`Калорийность меняется резко (${kcal0} → ${c.kcal}). Без экстремальных диет.`); }
        lines.push({ label: 'Ккал/сутки', before: String(kcal0), after: String(c.kcal), danger: c.kcal < 1800 });
        lines.push({ label: 'Белок, г', before: String(cur?.proteinG ?? '—'), after: String(c.protein_g) });
        for (const [k, l] of [['fat_g', 'Жиры, г'], ['carbs_g', 'Углеводы, г'], ['fiber_g', 'Клетчатка, г']] as const) if (c[k] != null) lines.push({ label: l, before: String((cur as any)?.[k === 'fat_g' ? 'fatG' : k === 'carbs_g' ? 'carbsG' : 'fiberG'] ?? '—'), after: String(c[k]) });
        payload = { targets: { kcal: c.kcal, proteinG: c.protein_g, fatG: c.fat_g ?? null, carbsG: c.carbs_g ?? null, fiberG: c.fiber_g ?? null, from: c.from ?? null } };
        break;
      }
      case 'body_measurement_schedule': {
        once('reminders.body');
        const r = remindersOf(data.settings);
        const next = { ...r, weigh: { ...r.weigh, ...(c.weigh ?? {}) }, waist: { ...r.waist, ...(c.waist ?? {}) }, measure: { ...r.measure, ...(c.measure?.enabled != null ? { enabled: c.measure.enabled } : {}), ...(c.measure?.day_of_month ? { dayOfMonth: c.measure.day_of_month } : {}) } };
        const WD = ['пн', 'вт', 'ср', 'чт', 'пт', 'сб', 'вс'];
        lines.push({ label: 'Взвешивание', before: r.weigh.enabled ? r.weigh.weekdays.map((d) => WD[d - 1]).join('/') : 'выкл.', after: next.weigh.enabled ? next.weigh.weekdays.map((d: number) => WD[d - 1]).join('/') : 'выкл.' });
        lines.push({ label: 'Талия', before: r.waist.enabled ? WD[r.waist.weekday - 1] : 'выкл.', after: next.waist.enabled ? WD[next.waist.weekday - 1] : 'выкл.' });
        lines.push({ label: 'Прочие замеры', before: r.measure.enabled ? `${r.measure.dayOfMonth}-го` : 'выкл.', after: next.measure.enabled ? `${next.measure.dayOfMonth}-го` : 'выкл.' });
        payload = { reminders: { weigh: next.weigh, waist: next.waist, measure: next.measure } };
        break;
      }
      case 'photo_schedule': {
        once('reminders.photo');
        const r = remindersOf(data.settings);
        const ps = { enabled: c.enabled ?? r.photoSession.enabled, dayOfMonth: c.day_of_month ?? r.photoSession.dayOfMonth };
        lines.push({ label: 'Фотосессия', before: r.photoSession.enabled ? `${r.photoSession.dayOfMonth}-го` : 'выкл.', after: ps.enabled ? `${ps.dayOfMonth}-го` : 'выкл.' });
        if (c.weekly) lines.push({ label: 'Фото раз в неделю', before: data.settings.photo.enabled ? 'вкл.' : 'выкл.', after: c.weekly.enabled ? 'вкл.' : 'выкл.' });
        payload = { photoSession: ps, weekly: c.weekly ?? null };
        break;
      }
      case 'goal': {
        once('goal');
        const g = data.settings.goals;
        if (c.target_weight_kg == null && c.start_weight_kg == null && c.kcal_reference == null && c.target_date === undefined && c.waist_target_cm === undefined && c.notes === undefined) { err(path, 'нет изменений'); break; }
        if (c.target_weight_kg != null && c.target_weight_kg !== g.targetWeightKg) lines.push({ label: 'Целевой вес', before: `${fmtNum(g.targetWeightKg)} кг`, after: `${fmtNum(c.target_weight_kg)} кг` });
        if (c.start_weight_kg != null && c.start_weight_kg !== g.startWeightKg) lines.push({ label: 'Стартовый вес', before: `${fmtNum(g.startWeightKg)} кг`, after: `${fmtNum(c.start_weight_kg)} кг` });
        if (c.kcal_reference != null && c.kcal_reference !== g.kcalReference) {
          const jump = c.kcal_reference < 1800 || Math.abs(c.kcal_reference - g.kcalReference) > 300;
          if (jump) { danger = true; warnings.push(`Ориентир калорий меняется резко (${g.kcalReference} → ${c.kcal_reference}).`); }
          lines.push({ label: 'Ориентир, ккал', before: String(g.kcalReference), after: String(c.kcal_reference), danger: jump });
        }
        const ge = data.settings.goalExtra ?? {};
        if (c.target_date !== undefined) lines.push({ label: 'Дата цели', before: ge.targetDate ? fmtShort(ge.targetDate) : '—', after: c.target_date ? fmtShort(c.target_date) : '—' });
        if (c.waist_target_cm !== undefined) lines.push({ label: 'Талия, цель', before: ge.waistTargetCm != null ? `${ge.waistTargetCm} см` : '—', after: c.waist_target_cm != null ? `${c.waist_target_cm} см` : '—' });
        payload = {
          goals: { ...g, startWeightKg: c.start_weight_kg ?? g.startWeightKg, targetWeightKg: c.target_weight_kg ?? g.targetWeightKg, kcalReference: c.kcal_reference ?? g.kcalReference },
          goalExtra: { ...ge, ...(c.target_date !== undefined ? { targetDate: c.target_date } : {}), ...(c.waist_target_cm !== undefined ? { waistTargetCm: c.waist_target_cm } : {}), ...(c.notes !== undefined ? { notes: c.notes } : {}) },
        };
        break;
      }
      case 'equipment_update': {
        once('equipment');
        if (!c.kettlebells_kg && !c.items) { err(path, 'нужно kettlebells_kg и/или items'); break; }
        const nb = c.kettlebells_kg ? [...new Set(c.kettlebells_kg as number[])].sort((a, b) => a - b) : eqNow.kettlebellsKg;
        const ni = c.items ?? eqNow.items;
        if (nb.join() !== eqNow.kettlebellsKg.join()) lines.push({ label: 'Гири', before: eqNow.kettlebellsKg.map((b) => `${fmtNum(b)} кг`).join(', ') || 'нет', after: nb.map((b: number) => `${fmtNum(b)} кг`).join(', ') || 'нет' });
        if (ni.join() !== eqNow.items.join()) lines.push({ label: 'Инвентарь', before: eqNow.items.map((x) => EQUIPMENT_LABELS[x] ?? x).join(', '), after: ni.map((x: string) => EQUIPMENT_LABELS[x] ?? x).join(', ') });
        danger = true;
        warnings.push('Инвентарь меняется — подтвердите, что он действительно есть дома.');
        payload = { equipment: { kettlebellsKg: nb, items: ni } };
        break;
      }
    }
    out.push({ key: `c${i}`, index: i, type, title, reason: c.reason ?? null, effectiveFrom, lines, warnings, danger, payload });
  });
  if (errors.length) return fail(errors);

  // 4. резкий рост объёма тренировок за 4 недели (по итоговому плану)
  const dangers: string[] = [];
  try {
    const trial = buildOpsV2(data, { ok: true, version: 2, title: '', summary: '', schemaVersion: root.schema_version, updateId, fileHash: hash, changes: out, warnings: [], dangers: [], duplicateOf: null }, 'probe', today, `${today}T12:00:00.000Z`, 'probe', { noBackup: true, noReplan: true });
    const after = applyOpsLocal(data, trial.ops);
    const before = plannedStrengthSets(data, today, 28), aft = plannedStrengthSets(after, today, 28);
    if (aft > before * 1.3 && aft - before >= 8) dangers.push(`Объём силовых за ближайшие 4 недели растёт: ${before} → ${aft} подходов (+${Math.round(((aft - before) / Math.max(1, before)) * 100)} %).`);
  } catch { /* оценка необязательна */ }
  // 5. меню: что приложение дополнит при пересчёте недель (например, ужин в день готовки из свежей партии)
  const mpc = out.find((c) => c.type === 'meal_plan');
  if (mpc) {
    try {
      const trial = buildOpsV2(data, { ok: true, version: 2, title: '', summary: '', schemaVersion: root.schema_version, updateId, fileHash: hash, changes: out, warnings: [], dangers: [], duplicateOf: null }, 'probe', today, `${today}T12:00:00.000Z`, 'probe', { noBackup: true });
      const after = weeklyOf(applyOpsLocal(data, trial.ops));
      for (const w0 of mpc.payload.weeks as WeekPlan[]) {
        const w1 = after?.weeks[w0.id];
        if (!w1) { mpc.warnings.push(`Неделя «${w0.title}» не попала в план после пересчёта — проверьте даты.`); continue; }
        for (const [d, sl] of Object.entries(w1.meals)) for (const s of MEAL_SLOTS) {
          const m = sl[s];
          if (!m || w0.meals[d]?.[s]) continue;
          mpc.lines.push({ label: `${fmtShort(d)} · ${MEAL_LABELS[s]}`, before: data.planDays[d]?.meals?.[s] ?? 'нет плана', after: `${m.r ? LIB[m.r]?.title ?? createdRecipes[m.r]?.title ?? m.r : m.title ?? '—'} (дополнено приложением${m.src === 'cook' ? ' из готовки' : ''})` });
        }
        for (const ci of w1.cook) { const c0 = w0.cook.find((x) => x.r === ci.r); if (c0 && c0.servings !== ci.servings) mpc.warnings.push(`${LIB[ci.r]?.title ?? createdRecipes[ci.r]?.title ?? ci.r}: партия ${ci.servings} порц. (в файле ${c0.servings}) — с учётом дня готовки.`); }
      }
    } catch { /* пересчёт недель — только для просмотра */ }
  }
  for (const c of out) if (c.danger) dangers.push(`${c.title}: ${c.warnings.filter(Boolean)[0] ?? 'требует внимания'}`);
  return { ok: true, version: 2, title: root.title, summary: root.summary ?? '', schemaVersion: root.schema_version, updateId, fileHash: hash, changes: out, warnings: fileWarnings.filter(Boolean), dangers, duplicateOf };
}

// ------------------------------------------------------------------ применение

const applyOpsLocal = (d: AppData, ops: Op[]): AppData => applyOps(d, ops);
const replanLocal = (d: AppData, today: ISODate, now: string): Op[] => weeklyReplanAll(d, today, { now }).ops;
const toStoresLocal = (d: AppData): Record<string, any[]> => dataToStores(d);

export const SNAPSHOT_STORES = ['exercises', 'programs', 'trainingPlan', 'customRecipes', 'customProducts', 'templateVersions', 'shoppingEvents', 'cookingEvents', 'planDays'] as const;
const SETTINGS_KEYS = ['weekly', 'progression', 'recovery', 'adaptations', 'nutritionTargets', 'reminders', 'goals', 'goalExtra', 'equipment', 'tripNutritionGuide', 'photo'] as const;

export function buildOpsV2(
  data: AppData, parsed: Extract<ParseResultV2, { ok: true }>, fileName: string, today: ISODate, now: string, patchId: string,
  opts: { noBackup?: boolean; noReplan?: boolean; appVersion?: string } = {},
): { ops: Op[]; record: PatchRecord } {
  const ops: Op[] = [];
  const s: Settings = { ...data.settings };
  const touched = new Set<string>();
  const applied: ChangeSummary[] = [];
  const backupId = `imp-${now}`;
  if (!opts.noBackup) {
    const b: BackupRec = { id: backupId, createdAt: now, reason: `Перед импортом «${parsed.title}» (${fileName})`, appVersion: opts.appVersion ?? '', fromMenu: null, toMenu: null, stores: toStoresLocal(data) };
    ops.push({ store: 'backups', put: b });
  }
  const tvPut = (t: WorkoutTemplate, from: ISODate, reason: string | null) => {
    const tv: TemplateVersion = { id: `${t.id}@${patchId}@${from}`, templateId: t.id, effectiveFrom: from, template: t, source: 'import', patchId, reason, createdAt: now };
    ops.push({ store: 'templateVersions', put: tv });
  };
  for (const c of parsed.changes) {
    applied.push({ id: c.key, type: c.type, title: c.title, effectiveFrom: c.effectiveFrom, reason: c.reason, lines: c.lines });
    const p = c.payload;
    switch (c.type) {
      case 'exercise_create': ops.push({ store: 'exercises', put: toExercise(p.exercise, patchId, now) }); break;
      case 'exercise_update': {
        const cur = exerciseDefsOf(data)[p.id];
        const patch: Partial<ExerciseDef> = {};
        for (const [k, v] of Object.entries(p.fields)) (patch as any)[EX_FIELD[k]] = v;
        ops.push({ store: 'exercises', put: { ...cur, ...patch, source: cur.source === 'builtin' ? 'builtin' : 'import', patchId, updatedAt: now } });
        break;
      }
      case 'exercise_archive': {
        const cur = exerciseDefsOf(data)[p.id];
        ops.push({ store: 'exercises', put: { ...cur, status: p.archived ? 'archived' : 'active', patchId, updatedAt: now } });
        break;
      }
      case 'workout_template_create': case 'workout_template_update': case 'workout_template_archive':
        tvPut(p.template, p.effectiveFrom, c.reason); break;
      case 'calendar_training':
        for (const d of p.days) {
          if (d.templateId === 'program') { ops.push({ store: 'trainingPlan', del: d.date }); continue; }
          const rec: TrainingPlanRec = { date: d.date, templateId: d.templateId, label: d.label, time: d.time, note: d.note, source: 'import', patchId, updatedAt: now };
          ops.push({ store: 'trainingPlan', put: rec });
        }
        break;
      case 'training_program': {
        const cur = data.programs?.[p.program.id];
        const prog: TrainingProgram = { ...p.program, source: 'import', patchId, createdAt: cur?.createdAt ?? now, updatedAt: now };
        ops.push({ store: 'programs', put: prog });
        break;
      }
      case 'progression_rule': s.progression = p.progression; touched.add('progression'); break;
      case 'recovery_plan':
        s.recovery = p.recovery; touched.add('recovery');
        if (p.adaptation) { s.adaptations = [...(s.adaptations ?? []).filter((a) => a.to < p.adaptation.from), { ...p.adaptation, createdAt: now }]; touched.add('adaptations'); }
        break;
      case 'meal_plan': {
        const ws = s.weekly as WeeklySettings;
        const weeks = { ...ws.weeks };
        for (const id of p.replaced) delete weeks[id];
        for (const w of p.weeks as WeekPlan[]) weeks[w.id] = { ...w, approvedAt: now, createdAt: now, patchId };
        s.weekly = { ...ws, weeks };
        touched.add('weekly');
        if (p.tripGuide) { s.tripNutritionGuide = p.tripGuide; touched.add('tripNutritionGuide'); }
        break;
      }
      case 'recipe_create': case 'recipe_update':
        for (const x of p.products) ops.push({ store: 'customProducts', put: toProduct(x, patchId, now) });
        ops.push({ store: 'customRecipes', put: { ...toRecipe(p.recipe, patchId, now), createdAt: data.customRecipes?.[p.recipe.id]?.createdAt ?? now } });
        break;
      case 'meal_prep_event':
        for (const e of p.events) {
          for (const x of Object.values(data.cookingEvents)) if (x.date === e.date && x.eventType === 'meal_prep' && x.source === 'import') ops.push({ store: 'cookingEvents', del: x.id });
          if (e.action === 'remove') continue;
          const ev: CookingEvent = {
            id: `cook-${e.date}-${patchId}`, date: e.date, eventType: 'meal_prep', title: e.title || 'Готовка', sourceText: e.dishes.map((d: any) => d.text).join('; '),
            forDaysText: e.forText || (e.forDates.length ? `На ${e.forDates.map(fmtShort).join(', ')}` : ''), forDates: e.forDates,
            storage: e.storage || 'Порционно остудить; хранить до 3 дней; лишнее — в морозилку', dishes: e.dishes.map((d: any) => ({ text: d.text, recipeIds: d.recipeIds, comment: null })), source: 'import', patchId,
          };
          ops.push({ store: 'cookingEvents', put: ev });
        }
        break;
      case 'shopping_event':
        for (const e of p.events) {
          for (const x of Object.values(data.shoppingEvents)) if (x.date === e.date && x.source === 'import') ops.push({ store: 'shoppingEvents', del: x.id });
          if (e.action === 'remove') continue;
          const ev: ShoppingEvent = { id: `shop-${e.date}-${patchId}`, date: e.date, title: e.title || 'Закупка', forDatesText: e.forText, items: e.items, source: 'import', patchId };
          ops.push({ store: 'shoppingEvents', put: ev });
        }
        break;
      case 'nutrition_targets': s.nutritionTargets = p.targets; touched.add('nutritionTargets'); break;
      case 'body_measurement_schedule': s.reminders = { ...remindersOf(s), ...p.reminders }; touched.add('reminders'); break;
      case 'photo_schedule':
        s.reminders = { ...remindersOf(s), photoSession: p.photoSession }; touched.add('reminders');
        if (p.weekly) { s.photo = { ...s.photo, enabled: p.weekly.enabled, ...(p.weekly.weekday ? { weekday: p.weekly.weekday } : {}) }; touched.add('photo'); }
        break;
      case 'goal': s.goals = p.goals; s.goalExtra = p.goalExtra; touched.add('goals'); touched.add('goalExtra'); break;
      case 'equipment_update': s.equipment = p.equipment; touched.add('equipment'); break;
    }
  }
  if (touched.size) ops.push({ store: 'settings', put: s });
  // недели питания и записи дней — по новому меню (прошлое и отмеченное не меняется)
  if (!opts.noReplan && weeklyOf({ ...data, settings: s } as AppData)) {
    const mid = applyOpsLocal(data, ops);
    ops.push(...replanLocal(mid, today, now));
  }
  const snapshotV3 = {
    stores: Object.fromEntries(SNAPSHOT_STORES.map((k) => [k, Object.values((data as any)[k] ?? {})])),
    settings: Object.fromEntries(SETTINGS_KEYS.map((k) => [k, { had: k in data.settings && (data.settings as any)[k] !== undefined, value: (data.settings as any)[k] ?? null }])),
  };
  const record: PatchRecord = {
    id: patchId, importedAt: now, fileName, title: parsed.title, summary: parsed.summary, schemaVersion: parsed.schemaVersion, status: 'applied', applied, rejected: [],
    snapshot: { planDays: [], templateVersions: [], shoppingEvents: [], cookingEvents: [], goals: { ...data.settings.goals } },
    snapshotV3, fileHash: parsed.fileHash, updateId: parsed.updateId, backupId: opts.noBackup ? null : backupId, rolledBackAt: null,
  };
  ops.push({ store: 'patches', put: record });
  return { ops, record };
}

/** Отмена последнего импорта 2.0.0: планы, шаблоны, программы, рецепты и затронутые настройки — как до импорта.
 *  Факты (тренировки, подходы, вес, замеры, фото, отметки, покупки, готовка) не трогаются. */
export function rollbackOpsV2(data: AppData, patchId: string, today: ISODate, now: string): Op[] {
  const p = data.patches[patchId];
  if (!p || p.status !== 'applied' || !p.snapshotV3) throw new Error('Обновление уже отменено или не найдено');
  const latest = Object.values(data.patches).filter((x) => x.status === 'applied').sort((a, b) => (a.importedAt < b.importedAt ? 1 : -1))[0];
  if (latest?.id !== patchId) throw new Error('Сначала отмените более позднее обновление');
  const ops: Op[] = [];
  for (const k of SNAPSHOT_STORES) {
    if (k === 'planDays') continue; // записи дней пересчитываются ниже
    ops.push({ store: k, clear: true });
    for (const r of p.snapshotV3.stores[k] ?? []) ops.push({ store: k, put: r });
  }
  const s: any = { ...data.settings };
  for (const [k, v] of Object.entries(p.snapshotV3.settings)) { if (v.had) s[k] = v.value; else delete s[k]; }
  // недели, которые пользователь начал вести после импорта (отметки, запасы), не откатываются
  if (data.settings.weekly && s.weekly) {
    const keepIds = Object.values((data.settings.weekly as WeeklySettings).weeks).filter((w) => w.patchId === patchId && (cookDone(data, w) || shopBought(data, w) || !!w.stockConfirmedAt)).map((w) => w.id);
    if (keepIds.length) throw new Error(`По неделям из этого импорта уже есть готовка, покупки или подтверждённые запасы — отмена изменила бы факты. Измените меню в разделе «Неделя».`);
  }
  ops.push({ store: 'settings', put: s });
  if (!s.weekly) {
    ops.push({ store: 'planDays', clear: true });
    for (const r of p.snapshotV3.stores.planDays ?? []) ops.push({ store: 'planDays', put: r });
  } else {
    const mid = applyOpsLocal(data, ops);
    ops.push(...replanLocal(mid, today, now));
  }
  ops.push({ store: 'patches', put: { ...p, status: 'rolled_back', rolledBackAt: now } });
  return ops;
}

export function dishTitle(id: string): string { return LIB[id]?.title ?? id; }
export { libDishId, dishNutrition };
