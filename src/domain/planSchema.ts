// Версия 3.0: формальная JSON Schema файла plan_update.json (schema_version 2.0.0). Этот же объект кладётся в
// архив отчёта как plan_update_schema.json, по нему же приложение проверяет файл перед импортом.
import type { Schema } from './jsonSchema';
import { MUSCLE_GROUPS } from '../state/types';

export const PLAN_UPDATE_SCHEMA_VERSION_V2 = '2.0.0';
export const CHANGE_TYPES_V2 = [
  'exercise_create', 'exercise_update', 'exercise_archive',
  'workout_template_create', 'workout_template_update', 'workout_template_archive',
  'calendar_training', 'training_program', 'progression_rule', 'recovery_plan',
  'meal_plan', 'recipe_create', 'recipe_update', 'meal_prep_event', 'shopping_event', 'nutrition_targets',
  'body_measurement_schedule', 'photo_schedule', 'goal', 'equipment_update',
] as const;
export type ChangeTypeV2 = (typeof CHANGE_TYPES_V2)[number];
export const CHANGE_TYPE_LABELS_V2: Record<ChangeTypeV2, string> = {
  exercise_create: 'Новое упражнение', exercise_update: 'Изменение упражнения', exercise_archive: 'Архив упражнения',
  workout_template_create: 'Новый шаблон тренировки', workout_template_update: 'Изменение шаблона', workout_template_archive: 'Архив шаблона',
  calendar_training: 'Тренировки по датам', training_program: 'Программа на период', progression_rule: 'Правила прогрессии', recovery_plan: 'Восстановление и адаптация',
  meal_plan: 'Меню', recipe_create: 'Новый рецепт', recipe_update: 'Изменение рецепта', meal_prep_event: 'Готовка', shopping_event: 'Закупка',
  nutrition_targets: 'Цели по питанию', body_measurement_schedule: 'График замеров', photo_schedule: 'График фото', goal: 'Цели', equipment_update: 'Инвентарь',
};

const str = (maxLength: number, extra: Schema = {}): Schema => ({ type: 'string', minLength: 1, maxLength, ...extra });
const optStr = (maxLength: number): Schema => ({ type: ['string', 'null'], maxLength });
const int = (minimum: number, maximum: number): Schema => ({ type: 'integer', minimum, maximum });
const num = (minimum: number, maximum: number): Schema => ({ type: 'number', minimum, maximum });
const range = (minimum: number, maximum: number, integer = true): Schema => ({ type: 'array', prefixItems: [{ type: integer ? 'integer' : 'number', minimum, maximum }, { type: integer ? 'integer' : 'number', minimum, maximum }], minItems: 2, maxItems: 2 });
const intOrRange = (minimum: number, maximum: number): Schema => ({ anyOf: [int(minimum, maximum), range(minimum, maximum)] });
const arr = (items: Schema, minItems: number, maxItems: number): Schema => ({ type: 'array', items, minItems, maxItems });
const obj = (properties: Record<string, Schema>, required: string[] = []): Schema => ({ type: 'object', properties, required, additionalProperties: false });
const change = (type: string, properties: Record<string, Schema>, required: string[]): Schema =>
  obj({ type: { const: type }, reason: { type: ['string', 'null'], maxLength: 1000, description: 'Почему это изменение (показывается пользователю)' }, ...properties }, ['type', ...required]);

const ref = (name: string): Schema => ({ $ref: `#/$defs/${name}` });

export const PLAN_UPDATE_SCHEMA: Schema = {
  $schema: 'https://json-schema.org/draft/2020-12/schema',
  $id: 'god-v-forme/plan_update/2.0.0',
  title: 'plan_update.json — обновление плана для приложения «Мой год в форме» (версия 3.0)',
  description: 'Только данные: никакого кода, HTML и ссылок. Файл применяется целиком после просмотра и подтверждения пользователем; при любой ошибке не применяется ничего.',
  type: 'object',
  additionalProperties: false,
  required: ['schema_version', 'update_type', 'update_id', 'title', 'changes'],
  properties: {
    schema_version: { const: '2.0.0' },
    update_type: { const: 'plan_update' },
    update_id: { type: 'string', pattern: '^[A-Za-z0-9][A-Za-z0-9_.-]{2,79}$', description: 'Уникальный id файла (латиница, цифры, _ . -). Повторный импорт того же файла не создаёт дублей.' },
    title: str(200),
    summary: { type: 'string', maxLength: 3000 },
    created_at: { type: 'string', maxLength: 40 },
    created_by: { type: 'string', maxLength: 80 },
    based_on_period: obj({ from: ref('date'), to: ref('date') }, ['from', 'to']),
    notes: { type: 'string', maxLength: 3000 },
    changes: arr({ oneOf: CHANGE_TYPES_V2.map((t) => ref(`change_${t}`)) }, 1, 300),
  },
  $defs: {
    date: { type: 'string', pattern: '^\\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\\d|3[01])$', description: 'ГГГГ-ММ-ДД' },
    time: { type: 'string', pattern: '^([01]\\d|2[0-3]):[0-5]\\d$', description: 'ЧЧ:ММ' },
    id: { type: 'string', pattern: '^[a-z][a-z0-9_]{1,59}$', description: 'латиница в нижнем регистре, цифры и _, начинается с буквы' },
    muscle: { enum: [...MUSCLE_GROUPS] },
    exercise_category: { enum: ['strength', 'core', 'isometric', 'cardio', 'warmup', 'mobility', 'recovery'] },
    measure: { enum: ['reps', 'seconds', 'minutes', 'kg'] },
    equipment_id: { type: 'string', pattern: '^[a-z][a-z0-9_]{1,39}$' },
    nutrition: obj({ kcal: num(0, 3000), protein_g: num(0, 300), fat_g: num(0, 300), carbs_g: num(0, 500), fiber_g: { type: ['number', 'null'], minimum: 0, maximum: 100 } }, ['kcal', 'protein_g', 'fat_g', 'carbs_g']),
    exercise: obj({
      id: ref('id'), name: str(80), category: ref('exercise_category'),
      primary_muscles: arr(ref('muscle'), 0, 6), secondary_muscles: arr(ref('muscle'), 0, 8), equipment: arr(ref('equipment_id'), 1, 5),
      start_position: str(600), steps: arr(str(400), 1, 12), breathing: str(300), mistakes: arr(str(300), 1, 10), precautions: arr(str(300), 0, 10),
      easier: str(400), easier_id: { anyOf: [ref('id'), { type: 'null' }] }, harder: str(400), harder_id: { anyOf: [ref('id'), { type: 'null' }] },
      per_side: { enum: ['руку', 'ногу', 'сторону', null] }, measure: arr(ref('measure'), 1, 3), rest_sec: intOrRange(0, 300), level: int(1, 3),
      min_kg_note: optStr(300), alternatives: arr(ref('id'), 0, 6),
    }, ['id', 'name', 'category', 'primary_muscles', 'secondary_muscles', 'equipment', 'start_position', 'steps', 'breathing', 'mistakes', 'easier', 'harder', 'per_side', 'measure', 'rest_sec', 'level']),
    template_item: obj({
      exercise_id: ref('id'), sets: int(1, 10),
      reps: { type: ['integer', 'null'], minimum: 1, maximum: 100 }, seconds: { type: ['integer', 'null'], minimum: 5, maximum: 900 },
      minutes: { anyOf: [num(1, 180), range(1, 180, false), { type: 'null' }] },
      per_side: { enum: ['руку', 'ногу', 'сторону', null] }, weight_kg: { type: ['number', 'null'], minimum: 0, maximum: 64, description: 'только имеющиеся гири; null — без гири' },
      tempo: { anyOf: [{ type: 'string', pattern: '^\\d-\\d-\\d-\\d$', description: 'эксцентрика-пауза-концентрика-пауза, например 3-1-1-0' }, { type: 'null' }] },
      pause_top_sec: { type: ['integer', 'null'], minimum: 0, maximum: 10 }, pause_bottom_sec: { type: ['integer', 'null'], minimum: 0, maximum: 10 },
      rir: { anyOf: [int(0, 5), range(0, 5), { type: 'null' }] }, rest_sec: { anyOf: [int(15, 300), range(15, 300), { type: 'null' }] },
      easier: { anyOf: [obj({ exercise_id: { anyOf: [ref('id'), { type: 'null' }] }, weight_kg: { type: ['number', 'null'], minimum: 0, maximum: 64 }, reps: { type: ['integer', 'null'], minimum: 1, maximum: 100 }, seconds: { type: ['integer', 'null'], minimum: 5, maximum: 900 }, note: optStr(300) }), { type: 'null' }] },
      alternative: { anyOf: [obj({ exercise_id: ref('id'), reps: { type: ['integer', 'null'], minimum: 1, maximum: 100 }, note: optStr(300) }, ['exercise_id']), { type: 'null' }] },
      condition: optStr(300), note: optStr(300), weight_note: optStr(200),
    }, ['exercise_id', 'sets']),
    template: obj({
      id: ref('id'), name: str(60), template_type: { enum: ['strength', 'cardio', 'recovery', 'mobility', 'custom'] },
      duration_min: { anyOf: [range(5, 180), { type: 'null' }] }, rest_sec: { anyOf: [range(15, 300), { type: 'null' }] }, description: { type: 'string', maxLength: 600 },
      items: arr(ref('template_item'), 1, 25),
    }, ['id', 'name', 'template_type', 'items']),
    item_update: obj({
      exercise_id: ref('id'), occurrence: int(1, 10), sets: int(1, 10),
      reps: { type: ['integer', 'null'], minimum: 1, maximum: 100 }, seconds: { type: ['integer', 'null'], minimum: 5, maximum: 900 },
      minutes: { anyOf: [num(1, 180), range(1, 180, false), { type: 'null' }] }, weight_kg: { type: ['number', 'null'], minimum: 0, maximum: 64 },
      tempo: { anyOf: [{ type: 'string', pattern: '^\\d-\\d-\\d-\\d$' }, { type: 'null' }] }, pause_top_sec: { type: ['integer', 'null'], minimum: 0, maximum: 10 }, pause_bottom_sec: { type: ['integer', 'null'], minimum: 0, maximum: 10 },
      rir: { anyOf: [int(0, 5), range(0, 5), { type: 'null' }] }, rest_sec: { anyOf: [int(15, 300), range(15, 300), { type: 'null' }] }, note: optStr(300),
    }, ['exercise_id']),
    program: obj({
      id: ref('id'), name: str(80), from: ref('date'), to: { anyOf: [ref('date'), { type: 'null' }] },
      schedule: arr(obj({ weekday: int(1, 7), template_id: { anyOf: [ref('id'), { const: 'rotation' }] }, time: { anyOf: [ref('time'), { type: 'null' }] } }, ['weekday', 'template_id']), 0, 7),
      rotation: arr(ref('id'), 0, 8), note: optStr(400),
    }, ['id', 'name', 'from', 'schedule']),
    meal: obj({
      recipe_id: { anyOf: [ref('id'), { type: 'null' }] }, title: optStr(120), src: { enum: ['cook', 'fresh', 'stock'] },
      add: arr({ type: 'string', pattern: '^add-[a-z0-9-]+$' }, 0, 4), note: optStr(300),
    }, []),
    meal_week: obj({
      title: optStr(80), cook_date: { anyOf: [ref('date'), { type: 'null' }] }, cook_time: { anyOf: [ref('time'), { type: 'null' }] }, shop_date: { anyOf: [ref('date'), { type: 'null' }] },
      days: arr(obj({
        date: ref('date'), relax_day: { type: 'boolean' }, note: optStr(300),
        meals: obj({ breakfast: ref('meal'), lunch: ref('meal'), snack: ref('meal'), dinner: ref('meal') }),
      }, ['date']), 1, 14),
    }, ['days']),
    product: obj({
      id: ref('id'), name: str(100), category: str(40), unit: { enum: ['g', 'ml', 'pcs'] }, piece_g: { type: ['number', 'null'], minimum: 1, maximum: 2000 },
      nutrition_per_100g: ref('nutrition'), cooked_factor: { type: ['number', 'null'], minimum: 0.2, maximum: 5, description: 'готовая масса на 1 г сырого' },
      edible_ratio: { type: ['number', 'null'], minimum: 0.2, maximum: 1 }, storage: { enum: ['fridge', 'freezer', 'pantry'] }, shelf_days: int(1, 1000),
      pack: { anyOf: [obj({ size: num(1, 10000), label: str(40) }, ['size', 'label']), { type: 'null' }] }, price_rub: { type: ['number', 'null'], minimum: 0, maximum: 100000, description: 'ориентир цены упаковки' },
    }, ['id', 'name', 'category', 'unit', 'nutrition_per_100g', 'storage', 'shelf_days']),
    recipe: obj({
      id: ref('id'), kind: { enum: ['breakfast', 'snack', 'main'] }, title: str(120), servings: int(1, 12),
      ingredients: arr(obj({ product_id: ref('id'), qty: num(0.1, 5000), state: { enum: ['raw', 'cooked'] }, note: optStr(160) }, ['product_id', 'qty', 'state']), 1, 30),
      steps: arr(obj({ text: str(500), equipment: { enum: ['аэрогриль', 'электрогриль', 'плита', 'без нагрева', null] }, minutes: optStr(20) }, ['text']), 1, 20),
      time: obj({ active_min: int(0, 300), total_min: int(0, 1440) }, ['active_min', 'total_min']),
      storage: obj({ fridge_days: int(0, 7), freeze: { type: 'boolean' }, freeze_months: { type: ['integer', 'null'], minimum: 1, maximum: 6 }, note: optStr(300) }, ['fridge_days', 'freeze']),
      nutrition_per_serving: { anyOf: [ref('nutrition'), { type: 'null' }] }, cuisine: optStr(40), tags: arr(str(30), 0, 8), equipment: arr({ enum: ['аэрогриль', 'электрогриль', 'плита', 'без нагрева'] }, 0, 4),
      alternatives: arr(ref('id'), 0, 6),
    }, ['id', 'kind', 'title', 'servings', 'ingredients', 'steps', 'time', 'storage']),
    cook_event: obj({
      date: ref('date'), action: { enum: ['upsert', 'remove'] }, title: optStr(80),
      dishes: arr({ anyOf: [str(120), obj({ text: str(120), recipe_ids: arr(ref('id'), 0, 5) }, ['text'])] }, 0, 20),
      for_dates: arr(ref('date'), 0, 14), for_days_text: optStr(100), storage: optStr(300),
    }, ['date']),
    shop_event: obj({
      date: ref('date'), action: { enum: ['upsert', 'remove'] }, title: optStr(80), for_dates_text: optStr(60),
      items: arr(obj({ name: str(80), unit: str(12), qty: num(0, 1000), category: optStr(30), price_per_unit_rub: { type: ['number', 'null'], minimum: 0, maximum: 100000 }, price_estimate_rub: { type: ['number', 'null'], minimum: 0, maximum: 100000 }, note: optStr(160) }, ['name', 'unit', 'qty']), 0, 200),
    }, ['date']),

    change_exercise_create: change('exercise_create', { exercise: ref('exercise') }, ['exercise']),
    change_exercise_update: change('exercise_update', { exercise_id: ref('id'), fields: { type: 'object', minProperties: 1, description: 'любые поля exercise, кроме id' } }, ['exercise_id', 'fields']),
    change_exercise_archive: change('exercise_archive', { exercise_id: ref('id'), archived: { type: 'boolean' } }, ['exercise_id']),
    change_workout_template_create: change('workout_template_create', { effective_from: ref('date'), template: ref('template') }, ['effective_from', 'template']),
    change_workout_template_update: change('workout_template_update', {
      template_id: ref('id'), effective_from: ref('date'), name: str(60), template_type: { enum: ['strength', 'cardio', 'recovery', 'mobility', 'custom'] }, description: { type: 'string', maxLength: 600 },
      rest_sec: { anyOf: [range(15, 300), { type: 'null' }] }, duration_min: { anyOf: [range(5, 180), { type: 'null' }] },
      items: arr(ref('template_item'), 1, 25), item_updates: arr(ref('item_update'), 1, 25),
    }, ['template_id', 'effective_from']),
    change_workout_template_archive: change('workout_template_archive', { template_id: ref('id'), effective_from: ref('date'), archived: { type: 'boolean' } }, ['template_id', 'effective_from']),
    change_calendar_training: change('calendar_training', {
      days: arr(obj({ date: ref('date'), template_id: { anyOf: [ref('id'), { enum: ['rest', 'program'] }] }, time: { anyOf: [ref('time'), { type: 'null' }] }, label: optStr(60), note: optStr(300) }, ['date', 'template_id']), 1, 400),
    }, ['days']),
    change_training_program: change('training_program', { program: ref('program'), archived: { type: 'boolean' } }, ['program']),
    change_progression_rule: change('progression_rule', {
      rules: obj({ easy_streak: int(1, 6), rep_step: int(1, 3), hold_step_sec: int(1, 15), max_sets: int(2, 8), reps_before_kg_up: int(6, 25), break_days: int(5, 60) }),
    }, ['rules']),
    change_recovery_plan: change('recovery_plan', {
      recovery: obj({ adaptation_days: int(3, 21), sets_factor: num(0.3, 1), lighter_kettlebell: { type: 'boolean' } }),
      adaptation: obj({ from: ref('date'), reason: str(120) }, ['from', 'reason']),
    }, []),
    change_meal_plan: change('meal_plan', { weeks: arr(ref('meal_week'), 1, 10), trip_nutrition_guide: arr(str(300), 0, 20) }, ['weeks']),
    change_recipe_create: change('recipe_create', { recipe: ref('recipe'), products: arr(ref('product'), 0, 30) }, ['recipe']),
    change_recipe_update: change('recipe_update', { recipe_id: ref('id'), recipe: ref('recipe'), products: arr(ref('product'), 0, 30) }, ['recipe_id', 'recipe']),
    change_meal_prep_event: change('meal_prep_event', { events: arr(ref('cook_event'), 1, 60) }, ['events']),
    change_shopping_event: change('shopping_event', { events: arr(ref('shop_event'), 1, 30) }, ['events']),
    change_nutrition_targets: change('nutrition_targets', {
      kcal: int(1200, 5000), protein_g: int(40, 300), fat_g: { type: ['integer', 'null'], minimum: 20, maximum: 250 }, carbs_g: { type: ['integer', 'null'], minimum: 50, maximum: 600 },
      fiber_g: { type: ['integer', 'null'], minimum: 10, maximum: 80 }, from: { anyOf: [ref('date'), { type: 'null' }] },
    }, ['kcal', 'protein_g']),
    change_body_measurement_schedule: change('body_measurement_schedule', {
      weigh: obj({ enabled: { type: 'boolean' }, weekdays: arr(int(1, 7), 1, 7), time: ref('time') }),
      waist: obj({ enabled: { type: 'boolean' }, weekday: int(1, 7) }),
      measure: obj({ enabled: { type: 'boolean' }, day_of_month: int(1, 28) }),
    }, []),
    change_photo_schedule: change('photo_schedule', { enabled: { type: 'boolean' }, day_of_month: int(1, 28), weekly: obj({ enabled: { type: 'boolean' }, weekday: int(1, 7) }, ['enabled']) }, []),
    change_goal: change('goal', {
      target_weight_kg: num(40, 250), start_weight_kg: num(40, 300), kcal_reference: int(1200, 5000), target_date: { anyOf: [ref('date'), { type: 'null' }] },
      waist_target_cm: { type: ['number', 'null'], minimum: 50, maximum: 200 }, notes: optStr(1000),
    }, []),
    change_equipment_update: change('equipment_update', { kettlebells_kg: arr(num(1, 64), 0, 10), items: arr(ref('equipment_id'), 1, 20) }, []),
  },
};
