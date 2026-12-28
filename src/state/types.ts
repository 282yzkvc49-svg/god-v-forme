import type { ISODate } from '../lib/dates';
import type { RecipePref, WeeklySettings } from '../domain/weekly';

export type MealSlot = 'breakfast' | 'lunch' | 'snack' | 'dinner';
export const MEAL_SLOTS: MealSlot[] = ['breakfast', 'lunch', 'snack', 'dinner'];
export const MEAL_LABELS: Record<MealSlot, string> = { breakfast: 'Завтрак', lunch: 'Обед', snack: 'Перекус', dinner: 'Ужин' };

/** Шаблон тренировки: встроенные (strength_a, strength_b, stepper, recovery) и любые свои — strength_c, mobility_1 и т. п. */
export type TemplateId = string;
/** Встроенные шаблоны (версия 1.0). Свои шаблоны — в templateVersions с любым id. */
export const TEMPLATE_IDS: TemplateId[] = ['strength_a', 'strength_b', 'stepper', 'recovery'];
export type TrainingKind = TemplateId | 'rest';

// ---------------------------------------------------------------- план (меняется только seed и импортом)

export interface PlanTraining {
  templateId: TrainingKind;
  label: string;
  time?: string | null;
}

export interface PlanDay {
  date: ISODate;
  source: 'seed' | 'import';
  patchId?: string | null;
  dayNumber?: number | null;
  relax: boolean;
  meals: Record<MealSlot, string> | null;
  relaxMealsText?: Record<MealSlot, string> | null;
  training: PlanTraining | null;
  drinks?: string | null;
  note?: string | null;
  kcalNote?: string | null;
  /** Экземпляр плана питания из шаблона (src/data/plan_template.json). */
  instanceId?: string | null;
  templateDay?: number | null;
  /** День командировки: вместо домашнего меню — варианты в гостинице, ресторане и из супермаркета. */
  tripId?: string | null;
  /** Подробные карточки приёмов пищи: блюда с количеством, из какой готовки взять порцию. */
  mealCards?: Record<MealSlot, MealCard> | null;
}

export interface MealCardPart {
  dishId: string;
  qty: number; // в единицах блюда: порции или граммы
  fresh: boolean; // готовится к этому приёму (не из партии)
  cookEventId?: string | null;
  storage?: 'fridge' | 'freeze' | 'pantry' | null;
  thawOn?: ISODate | null;
  /** Из того, что уже есть дома: чего не хватит — показать дефицит, а не докупать. */
  stockOnly?: boolean;
}

export interface MealCard {
  title: string;
  parts: MealCardPart[];
  /** Приём пищи отменён корректировкой (например, обед не дома). */
  cancelled?: boolean;
  /** Пояснение корректировки (почему блюдо заменено). */
  note?: string | null;
  /** Блюдо из меню, но по учёту каких-то продуктов нет — проверить дома. */
  check?: string | null;
}

export interface TemplateItem {
  exerciseId: string;
  sets: number;
  /** Версия 3.0: темп «эксцентрика-пауза-концентрика-пауза», например «3-1-1-0». */
  tempo?: string | null;
  /** Пауза в верхней / нижней точке, сек. */
  pauseTopSec?: number | null;
  pauseBottomSec?: number | null;
  /** Повторов в запасе (RIR): число или диапазон. */
  rir?: number | [number, number] | null;
  /** Отдых между подходами этого упражнения, сек (иначе — шаблона). */
  restSec?: number | [number, number] | null;
  /** Облегчённый вариант этого пункта (упражнение и/или вес). */
  easier?: { exerciseId?: string | null; kettlebellKg?: number | null; reps?: number | null; seconds?: number | null; note?: string | null } | null;
  reps?: number | null;
  seconds?: number | null;
  minutes?: number | [number, number] | null;
  perSide?: string | null;
  weightKg?: [number, number] | null;
  /** Явный вес гири: 12 или 16 кг; null — без гири. Автоматически не повышается. */
  kettlebellKg?: number | null;
  /** Более лёгкий вариант, если техника нарушается (например, 12 кг вместо 16). */
  fallbackKg?: number | null;
  /** Замена упражнения, если вес не удаётся безопасно контролировать. */
  alternative?: { exerciseId: string; reps?: number | null; note?: string | null } | null;
  /** Условие выполнения (показывается в карточке). */
  condition?: string | null;
  weightNote?: string | null;
  note?: string | null;
}

export interface WorkoutTemplate {
  id: TemplateId;
  name: string;
  type: 'strength' | 'cardio' | 'recovery' | 'mobility' | 'custom';
  /** Версия 3.0: шаблон убран из новых программ (история сохраняется). */
  archived?: boolean;
  durationMin: [number, number] | null;
  restSec: [number, number] | null;
  description: string;
  items: TemplateItem[];
}

export interface TemplateVersion {
  id: string;
  templateId: TemplateId;
  effectiveFrom: ISODate;
  template: WorkoutTemplate;
  source: 'seed' | 'import' | 'user';
  patchId?: string | null;
  reason?: string | null;
  createdAt: string;
}

export interface ShoppingItem {
  itemId: string;
  category: string;
  name: string;
  unit: string;
  qty: number;
  pricePerUnit: number | null;
  priceEstimate: number | null;
  note: string | null;
}

/** date — купить не позже (закупка до этой даты), use — когда продукт идёт в дело (для срока хранения). */
export interface ShoppingNeed { date: ISODate; label: string; qty: number; use?: ISODate }

/** Строка закупки, посчитанная из меню и готовок: сколько нужно, сколько купить, сколько останется. */
export interface ShopLine {
  productId: string;
  need: number; // нужно к этой закупке (единицы продукта, масса покупки с учётом несъедобной части)
  fromStock: number; // покроет остаток прошлых закупок
  buy: number; // купить
  packs: number | null; // упаковок; null — по весу
  cost: number;
  leftover: number;
  freezeNow: number; // заморозить в день покупки (нужно позже срока хранения)
  notes: string[];
  needs: ShoppingNeed[];
}

export interface ShoppingEvent {
  id: string;
  date: ISODate;
  title: string;
  forDatesText?: string | null;
  items: ShoppingItem[];
  source: 'seed' | 'import';
  patchId?: string | null;
  instanceId?: string | null;
  kind?: 'main' | 'topup' | 'trip' | null;
  tripId?: string | null;
  time?: string | null;
  lines?: ShopLine[] | null;
  covers?: { from: ISODate; to: ISODate } | null;
}

export interface CookingDish {
  text: string;
  recipeIds: string[];
  comment?: string | null;
}

export interface CookingEvent {
  id: string;
  date: ISODate;
  eventType: 'meal_prep' | 'relax_day';
  title: string;
  sourceText: string;
  forDaysText: string;
  forDates: ISODate[];
  storage: string;
  dishes: CookingDish[];
  source: 'seed' | 'import';
  patchId?: string | null;
  instanceId?: string | null;
  blockId?: string | null;
  kind?: 'main' | 'quick' | null;
  time?: string | null;
  timeNote?: string | null;
  items?: CookItem[] | null;
  /** Сырые продукты из морозилки: накануне переложить в холодильник. */
  thawProducts?: { productId: string; qty: number }[] | null;
  /** Своя готовка из того, что уже есть дома: чего не хватит — дефицит, а не докупка. */
  stockOnly?: boolean;
}

export interface CookUse {
  date: ISODate;
  slot: MealSlot;
  qty: number;
  via?: string | null; // блюдо, в которое входит (лаваш с индейкой и т. п.)
  storage: 'fridge' | 'freeze' | 'pantry';
  thawOn?: ISODate | null;
}

export interface CookItem {
  dishId: string;
  qty: number; // всего в единицах блюда
  uses: CookUse[];
}

// ---------------------------------------------------------------- справочники (из сборки)

export interface Exercise {
  id: string;
  name: string;
  equipment: string[];
  kind: 'reps' | 'time' | 'cardio';
  per_side?: string;
  figure: string;
  muscles: string;
  frames: string[];
  steps: string[];
  mistakes: string[];
  easier: string;
  warnings: string[];
  /** Версия 3.0: полное описание из справочника. */
  def?: ExerciseDef;
}

// ---------------------------------------------------------------- версия 3.0: справочник упражнений

export type MuscleGroup =
  | 'chest' | 'delts_front' | 'delts_side' | 'delts_rear' | 'biceps' | 'triceps' | 'forearms' | 'traps' | 'lats' | 'upper_back'
  | 'erectors' | 'abs' | 'obliques' | 'glutes' | 'quads' | 'hamstrings' | 'calves';
export const MUSCLE_GROUPS: MuscleGroup[] = [
  'chest', 'delts_front', 'delts_side', 'delts_rear', 'biceps', 'triceps', 'forearms', 'traps', 'lats', 'upper_back',
  'erectors', 'abs', 'obliques', 'glutes', 'quads', 'hamstrings', 'calves',
];
export const MUSCLE_LABELS: Record<MuscleGroup, string> = {
  chest: 'Грудные мышцы', delts_front: 'Передние дельты', delts_side: 'Средние дельты', delts_rear: 'Задние дельты', biceps: 'Бицепс',
  triceps: 'Трицепс', forearms: 'Предплечья', traps: 'Трапециевидные мышцы', lats: 'Широчайшие мышцы спины', upper_back: 'Мышцы верхней части спины',
  erectors: 'Разгибатели спины', abs: 'Мышцы живота', obliques: 'Косые мышцы живота', glutes: 'Ягодичные мышцы', quads: 'Квадрицепсы',
  hamstrings: 'Задняя поверхность бедра', calves: 'Икроножные мышцы',
};
export type ExerciseCategory = 'strength' | 'core' | 'isometric' | 'cardio' | 'warmup' | 'mobility' | 'recovery';
export const EXERCISE_CATEGORY_LABELS: Record<ExerciseCategory, string> = {
  strength: 'Силовое', core: 'Мышцы корпуса', isometric: 'Изометрия (удержание)', cardio: 'Кардио', warmup: 'Разминка', mobility: 'Подвижность', recovery: 'Восстановление',
};
/** Инвентарь: kettlebell — гири (веса — в настройках), home_support — стена, стол, диван. */
export type EquipmentId = string;
export const EQUIPMENT_LABELS: Record<string, string> = {
  kettlebell: 'Гиря', stepper: 'Мини-степпер', bodyweight: 'Собственный вес', home_support: 'Опора дома (стена, стол, диван)',
  dumbbell: 'Гантели', barbell: 'Штанга', bench: 'Скамья', pullup_bar: 'Турник', band: 'Резиновая лента', mat: 'Коврик',
};
/** Что измеряется в подходе: повторы, секунды, минуты и/или вес в кг. */
export type MeasureType = 'reps' | 'seconds' | 'minutes' | 'kg';
export interface ExerciseDef {
  id: string;
  name: string;
  category: ExerciseCategory;
  primary: MuscleGroup[];
  secondary: MuscleGroup[];
  equipment: EquipmentId[];
  start: string;
  steps: string[];
  breathing: string;
  mistakes: string[];
  precautions: string[];
  easier: string;
  easierId?: string | null;
  harder: string;
  harderId?: string | null;
  /** Поочерёдно на каждую сторону: «руку», «ногу», «сторону»; null — двусторонне. */
  perSide: string | null;
  measure: MeasureType[];
  restSec: number | [number, number];
  /** 1 — начальный, 2 — средний, 3 — продвинутый. */
  level: 1 | 2 | 3;
  figure?: string | null;
  frames?: string[];
  /** Предупреждение, если с минимальной гирей 12 кг может быть тяжело, и безопасные альтернативы. */
  minKgNote?: string | null;
  alternatives?: string[];
  status?: 'active' | 'archived';
  source?: 'builtin' | 'user' | 'import';
  patchId?: string | null;
  createdAt?: string;
  updatedAt?: string;
}

/** Программа тренировок на период: дни недели → шаблоны; «rotation» — по очереди из списка (А, Б, В, Г). */
export interface TrainingProgram {
  id: string;
  name: string;
  from: ISODate;
  to: ISODate | null;
  schedule: { weekday: number; templateId: string; time?: string | null }[];
  rotation: string[];
  note?: string | null;
  status: 'active' | 'archived';
  source: 'user' | 'import';
  patchId?: string | null;
  createdAt: string;
  updatedAt: string;
}

/** Тренировка на конкретную дату (импорт или вручную): важнее программы и расписания. */
export interface TrainingPlanRec {
  date: ISODate;
  templateId: TrainingKind;
  label?: string | null;
  time?: string | null;
  note?: string | null;
  source: 'plan' | 'import' | 'user';
  patchId?: string | null;
  updatedAt: string;
}

export type PainArea = 'knees' | 'lower_back' | 'shoulders' | 'elbows' | 'wrists' | 'neck' | 'hips' | 'ankles' | 'other';
export const PAIN_AREA_LABELS: Record<PainArea, string> = {
  knees: 'Колени', lower_back: 'Поясница', shoulders: 'Плечи', elbows: 'Локти', wrists: 'Запястья', neck: 'Шея', hips: 'Тазобедренные суставы', ankles: 'Голеностопы', other: 'Другое',
};
/** Дневник самочувствия (необязательный): шкалы 1–5, боль 0–10. */
export interface WellbeingRec {
  date: ISODate;
  sleepHours?: number | null;
  sleepQuality?: number | null;
  energy?: number | null;
  fatigue?: number | null;
  appetite?: number | null;
  stress?: number | null;
  soreness?: number | null;
  sick?: boolean | null;
  pains?: { area: PainArea; intensity: number; note?: string | null }[];
  comment?: string | null;
  updatedAt: string;
}
/** Болезнь: тренировки на паузе, процент выполнения не страдает. */
export interface SickPeriod { id: string; from: ISODate; to: ISODate | null; note?: string | null; createdAt: string; updatedAt: string }

/** Свой рецепт (импорт или вручную) в формате библиотеки. */
export interface CustomRecipe {
  id: string;
  kind: 'breakfast' | 'snack' | 'main';
  title: string;
  servings: number;
  ingredients: { p: string; q: number; note?: string | null; state?: 'raw' | 'cooked' | null }[];
  steps: { t: string; eq?: string | null; min?: string | null }[];
  time: { active: number; total: number };
  storage: { fridge_days: number; freeze: boolean; freeze_months?: number | null; note?: string | null };
  /** На порцию, если задано в файле (иначе считается по ингредиентам). */
  nutrition?: { kcal: number; p: number; f: number; c: number; fiber?: number | null } | null;
  cuisine?: string | null;
  tags?: string[];
  equipment?: string[];
  alternatives?: string[];
  source: 'import' | 'user';
  patchId?: string | null;
  createdAt: string;
  updatedAt: string;
}
/** Свой ингредиент (импорт): КБЖУ на 100 г, сырой/готовый вес, упаковка и ориентир цены. */
export interface CustomProduct {
  id: string;
  name: string;
  category: string;
  unit: 'g' | 'ml' | 'pcs';
  pieceG?: number | null;
  nutr: { kcal: number; p: number; f: number; c: number; fiber?: number | null };
  /** Масса готового продукта на 1 г сырого (крупы ≈ 2,5–3; мясо ≈ 0,7). */
  cookedFactor?: number | null;
  edibleRatio?: number | null;
  storage: 'fridge' | 'freezer' | 'pantry';
  shelfDays: number;
  pack?: { size: number; label: string } | null;
  priceRub?: number | null;
  url?: string | null;
  source: 'import' | 'user';
  patchId?: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface Ingredient {
  source_text: string;
  qty: number | null;
  qty_max: number | null;
  unit: string | null;
  name: string;
}

export interface RecipeStep {
  text: string;
  temperature_c: string | null;
  minutes: string | null;
}

export type RecipeType = 'main' | 'side' | 'breakfast' | 'lunch' | 'dinner' | 'snack' | 'other';

export interface Recipe {
  id: string;
  title: string;
  type: RecipeType;
  type_label: string;
  yield_text: string;
  servings: number | null;
  scalable: boolean;
  ingredients_text: string;
  ingredients: Ingredient[];
  method_text: string;
  steps: RecipeStep[];
  storage_ids: string[];
  source: string;
  user?: boolean;
  createdAt?: string;
}

export type MatchKind = 'exact' | 'alias' | 'similar' | 'simple' | 'unknown';

export interface MealMapEntry {
  id?: string;
  match: string;
  scope: 'component' | 'whole';
  kind: MatchKind;
  recipe_id: string | null;
  comment: string | null;
  user?: boolean;
}

// ---------------------------------------------------------------- пользовательские данные

export type TaskStatus = 'planned' | 'done' | 'skipped';

export type TaskKind =
  | 'meal' | 'training' | 'cooking' | 'shopping' | 'containers' | 'thaw' | 'weigh' | 'photo' | 'custom' | 'measure';

export interface TaskStatusRec {
  taskId: string;
  date: ISODate; // исходная плановая дата задачи
  kind: TaskKind;
  status: TaskStatus;
  updatedAt: string;
  /** Командировочный приём пищи: съел предложенный вариант или выбрал другое подходящее блюдо. */
  choice?: 'suggested' | 'other' | null;
  variantId?: string | null;
  comment?: string | null;
  /** Версия 3.0: что фактически съедено вместо плана (для фактических КБЖУ). */
  actual?: { title: string; recipeId?: string | null; portions?: number | null; kcal?: number | null; p?: number | null; f?: number | null; c?: number | null } | null;
}

/** Командировка: в эти дни вместо домашнего меню и тренировок — командировочный режим. */
export interface Trip {
  id: string;
  city: string;
  from: ISODate;
  to: ISODate; // включительно
  hotelBreakfast: boolean;
  fridge: boolean;
  canTrain: boolean;
  /** На следующий день после возвращения — тренировка по схеме, по самочувствию (а не восстановление). */
  trainNextDay?: boolean;
  comment: string | null;
  /** Фактические расходы на еду в поездке — отдельно от домашнего бюджета (необязательно). */
  foodExpensesRub?: number | null;
  createdAt: string;
  updatedAt: string;
}

export interface TaskMove {
  taskId: string;
  kind: TaskKind;
  fromDate: ISODate;
  toDate: ISODate;
  movedAt: string;
}

export interface CustomTask {
  id: string;
  date: ISODate;
  title: string;
  kind: 'custom' | 'training';
  templateId?: TemplateId | null;
  time?: string | null;
  note?: string | null;
  createdAt: string;
}

export type Difficulty = 'easy' | 'ok' | 'hard';
export type Feeling = 'great' | 'ok' | 'hard';
export const DIFFICULTY_LABELS: Record<Difficulty, string> = { easy: 'легко', ok: 'нормально', hard: 'тяжело' };
export const FEELING_LABELS: Record<Feeling, string> = { great: 'отлично', ok: 'нормально', hard: 'тяжело' };

export interface ExerciseLog {
  index: number;
  exerciseId: string;
  sets: boolean[];
  /** Фактические повторы (или секунды) по подходам; null — не записано. */
  reps?: (number | null)[] | null;
  /** Выбранный вариант упражнения (например, отжимания от возвышения вместо жима). */
  variantId?: string | null;
  weightKg?: number | null;
  difficulty?: Difficulty | null;
  minutes?: number | null;
  /** Версия 3.0: подробности по каждому подходу (необязательно). Пустые поля — не записано, а не «как в плане». */
  setLogs?: SetLog[] | null;
  /** Сложность упражнения в целом по шкале 1–5 (если не по подходам). */
  rpe?: number | null;
  /** Упражнение пропущено (например, из-за боли) — тренировка продолжается. */
  skipped?: 'pain' | 'other' | null;
  skipNote?: string | null;
  painArea?: PainArea | null;
}

/** Шкала сложности подхода: 1 — очень легко … 5 — предельная нагрузка. */
export const RPE_LABELS: Record<number, string> = { 1: 'Очень легко', 2: 'Легко', 3: 'Нормально', 4: 'Тяжело', 5: 'Предельная нагрузка' };
export interface SetLog {
  done: boolean;
  reps?: number | null;
  kg?: number | null;
  seconds?: number | null;
  rir?: number | null;
  rpe?: number | null;
  pain?: boolean | null;
  painArea?: PainArea | null;
  comment?: string | null;
}

export interface TrainingLog {
  id: string; // = id задачи тренировки
  plannedDate: ISODate;
  date: ISODate; // фактическая дата выполнения
  templateId: TemplateId;
  templateVersionId: string;
  /** Копия шаблона на момент начала — история не зависит от последующих обновлений и откатов. */
  templateSnapshot?: WorkoutTemplate | null;
  status: 'in_progress' | 'done' | 'skipped';
  startedAt?: string | null;
  finishedAt?: string | null;
  feeling?: Feeling | null;
  note?: string | null;
  stepperMinutes?: number | null;
  exercises: ExerciseLog[];
  quick?: boolean; // отмечено галочкой без подробностей
  updatedAt: string;
}

export interface WeightEntry { id: string; date: ISODate; kg: number; note?: string | null; createdAt: string }
/** Замер тела. Версия 3.0: любой параметр (kind + value в см). Старые записи — только талия (waistCm). */
export type MeasureKind =
  | 'height' | 'neck' | 'shoulders' | 'chest' | 'waist' | 'hips' | 'biceps_l' | 'biceps_r' | 'forearm_l' | 'forearm_r'
  | 'thigh_l' | 'thigh_r' | 'calf_l' | 'calf_r';
export interface Measurement { id: string; date: ISODate; kind?: MeasureKind; value?: number; waistCm?: number; note?: string | null; createdAt: string; updatedAt?: string }

/** Версия 3.0: сбоку слева/справа и дополнительные; 'side' — прежние фото «сбоку» (без стороны). */
export type PhotoPose = 'front' | 'side' | 'side_left' | 'side_right' | 'back' | 'extra';
export const POSE_LABELS: Record<PhotoPose, string> = { front: 'спереди', side: 'сбоку', side_left: 'сбоку слева', side_right: 'сбоку справа', back: 'со спины', extra: 'дополнительное' };
export interface PhotoMeta {
  id: string;
  date: ISODate;
  pose: PhotoPose | null;
  width: number;
  height: number;
  bytes: number;
  type: string;
  createdAt: string;
}
export interface PhotoBlobRec { id: string; full: Blob; thumb: Blob }

export interface ShoppingCheck {
  id: string; // eventId:itemId
  eventId: string;
  itemId: string;
  bought: boolean;
  atHome?: boolean; // «есть дома» — не покупать
  /** Нет в магазине (версия 2.0): позиция не куплена, нужна замена. */
  absent?: boolean;
  actualPrice?: number | null;
  updatedAt: string;
}

/** Галочки подпунктов: этапы готовки, контейнеры, шаги рецепта. */
export interface CheckRec {
  id: string;
  done: boolean;
  updatedAt: string;
}

export interface DayNote { date: ISODate; text: string; updatedAt: string }

export interface ExportRecord {
  id: string;
  createdAt: string;
  kind: 'monthly_report' | 'backup';
  fileName: string;
  period?: { from: ISODate; to: ISODate } | null;
  includedPhotos?: number;
  counts?: Record<string, number>;
  encrypted?: boolean;
  bytes?: number;
}

export interface Goals {
  startWeightKg: number;
  targetWeightKg: number;
  kcalReference: number;
}

export interface PlanSnapshot {
  planDays: PlanDay[];
  /** Версия 3.0: тренировки на даты (импорт 1.0.0 записывает и сюда). */
  trainingPlan?: TrainingPlanRec[];
  templateVersions: TemplateVersion[];
  shoppingEvents: ShoppingEvent[];
  cookingEvents: CookingEvent[];
  goals: Goals;
}

export interface ChangeLine {
  label: string;
  before: string;
  after: string;
  danger?: boolean;
}

export interface ChangeSummary {
  id: string;
  type: string;
  title: string;
  effectiveFrom?: string | null;
  reason?: string | null;
  lines: ChangeLine[];
}

export interface PatchRecord {
  id: string;
  importedAt: string;
  fileName: string;
  title: string;
  summary: string;
  schemaVersion: string;
  status: 'applied' | 'rolled_back';
  applied: ChangeSummary[];
  rejected: ChangeSummary[];
  snapshot: PlanSnapshot;
  rolledBackAt?: string | null;
  /** Версия 3.0 (схема 2.0.0): отпечаток файла и его update_id — защита от повторного применения. */
  fileHash?: string | null;
  updateId?: string | null;
  /** Резервная копия всех данных перед импортом (backups). */
  backupId?: string | null;
  /** Снимок плановых хранилищ и затронутых настроек до импорта — для отмены. */
  snapshotV3?: { stores: Record<string, any[]>; settings: Record<string, { had: boolean; value: unknown }> } | null;
}

export interface Settings {
  key: 'main';
  goals: Goals;
  mealTimes: Record<MealSlot, string>;
  trainingTimeWeekday: string;
  trainingTimeWeekend: string;
  weighIn: { enabled: boolean; weekday: number; time: string };
  photo: { enabled: boolean; weekday: number }; // фото прогресса раз в неделю, 1 = понедельник
  monthStartDay: number;
  containersEnabled: boolean;
  trainingStartDate: ISODate | null;
  postponeCardio: boolean;
  /** Программа питания: дата старта (день 1). null — ещё не выбрано. */
  plan: PlanSettings | null;
  /** Релакс-день каждого календарного месяца ('YYYY-MM' → дата); по умолчанию — последнее воскресенье. */
  relaxOverrides: Record<string, ISODate>;
  /** Расписание тренировок — своё, не зависит от даты старта питания. */
  training: TrainingSchedule;
  restDefaultSec: number;
  restAutoStart: boolean;
  restSound: boolean;
  photoMaxSide: number; // 0 — без уменьшения
  showWaist: boolean;
  theme: 'auto' | 'light' | 'dark';
  onboarded: boolean;
  installHintDismissed: boolean;
  lastBackupAt: string | null;
  /** Пользователь выбрал свой адрес доставки на av.ru перед проверкой товаров. */
  avAddressConfirmedAt?: string | null;
  /** id резервной копии автоматического обновления меню, отчёт о котором ещё не показан. */
  menuReportUnseen?: string | null;
  /** id резервной копии переноса командировки, отчёт о котором ещё не показан. */
  tripReportUnseen?: string | null;
  /** Перенос командировки ждёт подтверждения: затрагивает уже отмеченное. */
  tripMovePending?: { tripId: string; from: ISODate; to: ISODate; createdAt: string } | null;
  /** Учёт запасов включён: отметки «приготовлено» и «съедено» с этой даты списывают продукты. */
  inventory?: { since: ISODate; createdAt: string } | null;
  /** Фактически потрачено на домашние закупки цикла (если указано). */
  budgetSpent?: { amount: number; note: string | null; at: string } | null;
  /** Применённые корректировки по факту: id → когда. */
  corrections?: Record<string, string> | null;
  /** id резервной копии корректировки, отчёт о которой ещё не показан. */
  correctionReportUnseen?: string | null;
  /** Версия 2.0: недельный цикл (закупка и готовка раз в неделю, меню из библиотеки рецептов). */
  weekly?: WeeklySettings | null;
  /** Недельный цикл выключен (возврат к меню версии 1.9): когда, копия перед возвратом, сохранённые недели для включения обратно. */
  weeklyOff?: { at: string; backupId: string; weekly: WeeklySettings } | null;
  /** Библиотека рецептов: избранное, оценки, «больше не предлагать». */
  recipePrefs?: Record<string, RecipePref> | null;
  // ---- версия 3.0 (необязательные: пока не заданы — значения по умолчанию)
  profile?: { age?: number | null; heightCm?: number | null; sex?: 'm' | 'f' | null } | null;
  /** Доступный инвентарь: гири (кг) и прочее. */
  equipment?: { kettlebellsKg: number[]; items: EquipmentId[] } | null;
  /** Напоминания: взвешивание по дням недели, талия раз в неделю, остальные замеры и фотосессия — раз в месяц. */
  reminders?: Reminders | null;
  /** Последний выбор «Включить фотографии» в отчёте. */
  reportIncludePhotos?: boolean | null;
  /** Правила прогрессии (меняются импортом progression_rule). */
  progression?: ProgressionSettings | null;
  /** План восстановления после перерыва (импорт recovery_plan). */
  recovery?: RecoverySettings | null;
  /** Цели по питанию (импорт nutrition_targets). */
  nutritionTargets?: { kcal: number; proteinG: number; fatG?: number | null; carbsG?: number | null; fiberG?: number | null; from?: ISODate | null } | null;
  /** Приоритетные мышечные группы (для плана и аналитики). */
  priorityMuscles?: MuscleGroup[] | null;
  /** Адаптационные недели после перерыва — включает пользователь. */
  adaptations?: { from: ISODate; to: ISODate; reason: string; createdAt: string }[] | null;
  /** Рекомендации по питанию в командировках (импорт). */
  tripNutritionGuide?: string[] | null;
  /** Цели версии 3.0: дата, талия, заметки. */
  goalExtra?: { targetDate?: ISODate | null; waistTargetCm?: number | null; notes?: string | null } | null;
}

export interface Reminders {
  weigh: { enabled: boolean; weekdays: number[]; time: string };
  waist: { enabled: boolean; weekday: number };
  measure: { enabled: boolean; dayOfMonth: number };
  photoSession: { enabled: boolean; dayOfMonth: number };
  wellbeing: { enabled: boolean };
}
export interface ProgressionSettings {
  /** Сколько тренировок подряд «легко» (сложность 1–2, все подходы) — до предложения. */
  easyStreak: number;
  repStep: number;
  holdStepSec: number;
  maxSets: number;
  /** Повторов с чистой техникой до предложения следующей гири. */
  repsBeforeKgUp: number;
  /** Перерыв, после которого предлагается адаптационный период, дней. */
  breakDays: number;
}
export interface RecoverySettings {
  adaptationDays: number;
  /** Доля подходов в адаптационную неделю. */
  setsFactor: number;
  /** Гиря в адаптационную неделю — на ступень легче. */
  lighterKettlebell: boolean;
}

export interface PlanSettings {
  startDate: ISODate;
  /** Устарело (v4): релакс-день теперь календарный — Settings.relaxOverrides. */
  relaxDay?: number;
  instanceId: string;
  confirmed: boolean; // пользователь подтвердил дату (после обновления — false, пока не подтвердит)
  /** Какое меню применено (id шаблона); другое значение — доступно обновление меню с предпросмотром. */
  menuId?: string;
  setAt: string;
  /** Ручные корректировки поверх шаблона: отдельные приёмы пищи и свои готовки. */
  overrides?: PlanOverrides | null;
}

/** Замена приёма пищи поверх шаблона. */
export type SlotOverride =
  | { kind: 'cancel'; label: string }
  | { kind: 'dish'; dishId: string; note?: string | null; check?: string | null }
  | { kind: 'cook'; cookId: string; dishId: string; note?: string | null };

/** Своя готовка (не из партии шаблона): блюдо, порции и на какие приёмы. */
export interface CustomCook {
  id: string;
  date: ISODate;
  time: string;
  title: string;
  note?: string | null;
  items: { dishId: string; uses: { date: ISODate; slot: MealSlot }[] }[];
}

export interface PlanOverrides {
  /** Корректировка, которая их создала. */
  sourceId: string;
  days: Record<ISODate, Partial<Record<MealSlot, SlotOverride>>>;
  cooks: CustomCook[];
}

/** Учёт запасов: движения по продукту. Остаток = купленное + поступления − использованное − списанное ± исправления. */
export type StockKind = 'purchase' | 'use' | 'writeoff' | 'adjust';
export interface StockMove {
  id: string;
  date: ISODate;
  kind: StockKind;
  /** Количество в единицах товара (г, мл, шт.); у adjust — со знаком. */
  qty: number;
  /** Откуда: закупка, готовка (cook:<id>), приём пищи (meal:<дата>:<приём>), фото чеков, вручную. */
  source: string | null;
  note: string | null;
  /** false — расчёт/оценка, требует подтверждения. */
  confirmed: boolean;
  at: string;
}
export type StockPlace = 'fridge' | 'freezer' | 'pantry';
export interface StockRec {
  productId: string;
  location: StockPlace;
  moves: StockMove[];
  /** Когда пользователь проверил остаток; null — расчётный, «Требует подтверждения». */
  confirmedAt: string | null;
  /** Срок годности с упаковки, если указан. */
  expiresOn: ISODate | null;
  /** Когда упаковку вскрыли (версия 2.0): от этой даты считается безопасный срок открытой упаковки. */
  openedOn?: ISODate | null;
  note: string | null;
  updatedAt: string;
}

/** Готовая еда: что стало с порцией, которую не съели по плану. */
export interface ReadyFoodRec {
  id: string; // `${cookId}|${dishId}|${date}|${slot}`
  cookId: string;
  dishId: string;
  date: ISODate;
  slot: MealSlot;
  status: 'frozen' | 'writeoff' | 'eaten';
  at: string;
}

export interface TrainingSchedule {
  startDate: ISODate; // первый день программы тренировок; силовые чередуются А/Б начиная с неё
  strengthDays: number[]; // 1 = пн … 7 = вс
  cardioDays: number[];
}

export interface Meta {
  key: 'main';
  seedId: string;
  seedIds: string[];
  seedAppliedAt: string;
  createdAt: string;
  installDate: ISODate;
  dataVersion: number;
}

/** Замена товара, подтверждённая пользователем (товар есть в его корзине av.ru по его адресу). */
export interface ProductSub {
  /** Товар из каталога меню, который заменяет недоступный; null — свой товар av.ru. */
  catalogId: string | null;
  name: string;
  url: string; // только https://av.ru/i/<номер>
  packSize: number;
  packPrice: number;
  /** На 100 г (100 мл, для штучных — на 100 г при 1 шт. ≈ piece_g); null — как у исходного товара. */
  nutr: { kcal: number; p: number; f: number; c: number } | null;
  edibleRatio: number | null;
  /** Коэффициент граммовки в рецептах: сохраняет белок (мясо, рыба, молочное) или калорийность. */
  qtyFactor: number;
  confirmedAt: string;
}

/** Проверка товара в корзине av.ru по адресу пользователя. */
export interface AvProductRec {
  productId: string;
  status: 'available' | 'unavailable' | null;
  checkedAt: string | null;
  sub: ProductSub | null;
  updatedAt: string;
}

/** Внутренняя резервная копия перед изменением базы (обновление меню). */
export interface BackupRec {
  id: string;
  createdAt: string;
  reason: string;
  appVersion: string;
  fromMenu: string | null;
  toMenu: string | null;
  stores: Record<string, any[]>;
  /** Итог миграции для отчёта. */
  report?: MigrationReport | null;
  /** Итог переноса командировки для отчёта. */
  tripReport?: TripMoveReport | null;
  /** Итог корректировки по факту для отчёта. */
  correctionReport?: CorrectionReport | null;
}

/** Строка запасов в отчёте. */
export interface StockRow {
  productId: string;
  name: string;
  unit: 'g' | 'ml' | 'pcs';
  bought: number;
  used: number;
  writtenOff: number;
  adjusted: number;
  remaining: number;
  location: StockPlace;
  until: ISODate | null;
  expired: boolean;
  needsConfirm: boolean;
}

/** Корректировка по факту: что изменено в днях, готовках, запасах и закупках. */
export interface CorrectionReport {
  id: string;
  appliedAt: string;
  today: ISODate;
  marks: string[];
  dishes: { date: ISODate; slot: MealSlot; before: string; after: string }[];
  portions: string[];
  stock: StockRow[];
  needConfirm: string[];
  /** Небольшие закупки до второй основной (к 27–28.11). */
  extra: { id: string; date: ISODate; title: string; lines: { name: string; text: string; cost: number }[]; cost: number }[];
  main: { id: string; date: ISODate; lines: { name: string; need: string; fromStock: string; buy: string; cost: number }[]; cost: number; covered: string[] } | null;
  later: { date: ISODate; title: string; cost: number }[];
  budget: { total: number; spent: number; spentActual: boolean; planned: number; left: number };
  /** Чего по учёту не хватает к блюдам «из того, что есть дома» (не докупается). */
  deficits: string[];
  notes: string[];
  conflicts: string[];
  /** Редакция корректировки: 2 — меню 22–24.11 «нут с булгуром, индейка с гречкой, курица с рисом». */
  rev?: number;
  /** Обновление уже применённой первой редакции (запасы не пересоздаются). */
  revision?: boolean;
  /** Применено миграцией данных при запуске новой версии (без экрана подтверждения). */
  auto?: boolean;
  /** Меню 22–24.11 целиком — для предпросмотра. */
  menu?: CorrectionMenuRow[];
  /** Проверка минимальных остатков к новым блюдам. */
  checks?: CorrectionCheck[];
  /** Закупка на 22–24.11 не нужна: блюда этих дней — из запасов. */
  noPurchaseUntil?: ISODate | null;
}

export interface CorrectionMenuRow {
  date: ISODate;
  slot: MealSlot;
  title: string;
  /** kept — из текущего меню; new — новое блюдо из готовки; swap — замена из запасов; cancel — пропущен; marked — уже отмечено. */
  source: 'kept' | 'new' | 'swap' | 'cancel' | 'marked';
  note: string;
}

export interface CorrectionCheck {
  productId: string;
  name: string;
  need: string;
  have: number;
  haveText: string;
  /** ok — хватает; confirm — хватает по расчёту, проверьте дома; short — не хватает. */
  state: 'ok' | 'confirm' | 'short';
  text: string;
}

/** Перенос командировки: что поменялось в днях, готовке, закупках и тренировках. */
export interface TripMoveReport {
  appliedAt: string;
  today: ISODate;
  city: string;
  before: { from: ISODate; to: ISODate };
  after: { from: ISODate; to: ISODate };
  days: { date: ISODate; before: string; after: string }[];
  cooks: { title: string; text: string }[];
  shops: { title: string; text: string }[];
  trainings: { date: ISODate; before: string; after: string }[];
  costBefore: number;
  costAfter: number;
  frozenBefore: number;
  frozenAfter: number;
  /** Отмеченное пользователем, что пришлось изменить после подтверждения. */
  confirmed: string[];
}

export interface MigrationReport {
  appliedAt: string;
  startDate: ISODate;
  replacedDays: number;
  removedFutureCooks: number;
  removedFutureShops: number;
  mackerel: { removedPast: string[]; keptHistory: string[]; future: number };
  unknownRefsFixed: string[];
  keptMarks: string[];
  /** Применено автоматически при запуске новой версии (а не кнопкой). */
  auto?: boolean;
  /** Даты прежнего меню со скумбрией (с сегодняшнего дня), которые заменены новым меню. */
  mackerelDates?: { days: ISODate[]; cooks: ISODate[]; shops: ISODate[] };
}

export interface AppData {
  ready: boolean;
  settings: Settings;
  meta: Meta | null;
  planDays: Record<ISODate, PlanDay>;
  templateVersions: Record<string, TemplateVersion>;
  shoppingEvents: Record<string, ShoppingEvent>;
  cookingEvents: Record<string, CookingEvent>;
  taskStatus: Record<string, TaskStatusRec>;
  taskMoves: Record<string, TaskMove>;
  customTasks: Record<string, CustomTask>;
  trainingLogs: Record<string, TrainingLog>;
  weights: Record<string, WeightEntry>;
  measurements: Record<string, Measurement>;
  photos: Record<string, PhotoMeta>;
  shoppingChecks: Record<string, ShoppingCheck>;
  checks: Record<string, CheckRec>;
  trips: Record<string, Trip>;
  dayNotes: Record<ISODate, DayNote>;
  userRecipes: Record<string, Recipe>;
  mealLinks: Record<string, MealMapEntry>;
  exportHistory: Record<string, ExportRecord>;
  patches: Record<string, PatchRecord>;
  avProducts: Record<string, AvProductRec>;
  backups: Record<string, BackupRec>;
  stock: Record<string, StockRec>;
  readyFood: Record<string, ReadyFoodRec>;
  // версия 3.0
  exercises: Record<string, ExerciseDef>;
  programs: Record<string, TrainingProgram>;
  trainingPlan: Record<ISODate, TrainingPlanRec>;
  wellbeing: Record<ISODate, WellbeingRec>;
  sickPeriods: Record<string, SickPeriod>;
  customRecipes: Record<string, CustomRecipe>;
  customProducts: Record<string, CustomProduct>;
}

/** Хранилища-коллекции (в памяти — Record по ключу). */
export const RECORD_STORES = [
  'planDays', 'templateVersions', 'shoppingEvents', 'cookingEvents', 'taskStatus', 'taskMoves', 'customTasks',
  'trainingLogs', 'weights', 'measurements', 'photos', 'shoppingChecks', 'checks', 'dayNotes', 'userRecipes',
  'mealLinks', 'exportHistory', 'patches', 'trips', 'avProducts', 'backups', 'stock', 'readyFood',
  'exercises', 'programs', 'trainingPlan', 'wellbeing', 'sickPeriods', 'customRecipes', 'customProducts',
] as const;
export type RecordStore = (typeof RECORD_STORES)[number];

/** Ключ записи в каждом хранилище IndexedDB. */
export const STORE_KEYS: Record<RecordStore | 'settings' | 'meta' | 'photoBlobs', string> = {
  planDays: 'date',
  templateVersions: 'id',
  shoppingEvents: 'id',
  cookingEvents: 'id',
  taskStatus: 'taskId',
  taskMoves: 'taskId',
  customTasks: 'id',
  trainingLogs: 'id',
  weights: 'id',
  measurements: 'id',
  photos: 'id',
  shoppingChecks: 'id',
  checks: 'id',
  trips: 'id',
  avProducts: 'productId',
  backups: 'id',
  stock: 'productId',
  readyFood: 'id',
  exercises: 'id',
  programs: 'id',
  trainingPlan: 'date',
  wellbeing: 'date',
  sickPeriods: 'id',
  customRecipes: 'id',
  customProducts: 'id',
  dayNotes: 'date',
  userRecipes: 'id',
  mealLinks: 'id',
  exportHistory: 'id',
  patches: 'id',
  settings: 'key',
  meta: 'key',
  photoBlobs: 'id',
};

/** Хранилища плана: их снимает «снимок» перед импортом и восстанавливает откат. */
export const PLAN_STORES = ['planDays', 'templateVersions', 'shoppingEvents', 'cookingEvents'] as const;
export type PlanStore = (typeof PLAN_STORES)[number];

/** Хранилища пользователя: импорт плана их никогда не трогает. */
export const USER_STORES = [
  'taskStatus', 'taskMoves', 'customTasks', 'trainingLogs', 'weights', 'measurements', 'photos',
  'shoppingChecks', 'checks', 'dayNotes', 'userRecipes', 'mealLinks', 'exportHistory', 'patches', 'trips', 'avProducts',
  'stock', 'readyFood', 'wellbeing', 'sickPeriods',
] as const;
