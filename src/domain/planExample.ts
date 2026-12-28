// Версия 3.0: пример plan_update.json (схема 2.0.0) для архива отчёта. Даты считаются от дня выгрузки: пример
// проходит проверку приложения и показывает каждый вид изменения. Это иллюстрация формата, а не рекомендация:
// персональный план составляет ChatGPT по отчёту.
import type { AppData } from '../state/types';
import { addDays, isoWeekday, type ISODate } from '../lib/dates';
import { weekList, weeklyOf } from './weekly';

/** Первый понедельник, когда в приложении ещё нет недель меню (не раньше чем через 7 дней). */
export function exampleStart(data: AppData, today: ISODate): ISODate {
  const ws = weeklyOf(data);
  const last = weekList(ws).flatMap((w) => Object.keys(w.meals)).sort().slice(-1)[0];
  let d = addDays(today, 7);
  if (last && last >= d) d = addDays(last, 1);
  while (isoWeekday(d) !== 1) d = addDays(d, 1);
  return d;
}

export function planUpdateExample(data: AppData, today: ISODate) {
  const mon = exampleStart(data, today);
  const kcal = data.settings.nutritionTargets?.kcal ?? data.settings.goals.kcalReference;
  const protein = data.settings.nutritionTargets?.proteinG ?? 165;
  const bell = (data.settings.equipment?.kettlebellsKg ?? [12, 16]).slice().sort((a, b) => a - b)[0] ?? 12;
  return {
    schema_version: '2.0.0',
    update_type: 'plan_update',
    update_id: `example-${mon}`,
    title: 'ПРИМЕР: силовая В, программа на 30 дней и меню на 3 дня',
    summary: 'Пример формата. Не применяйте его как есть — составьте свой план по monthly_report.json.',
    created_by: 'ChatGPT',
    based_on_period: { from: addDays(today, -30), to: today },
    changes: [
      {
        type: 'exercise_create',
        reason: 'Изолированная работа на трицепс с гирей — без нового инвентаря.',
        exercise: {
          id: 'kb_overhead_triceps', name: 'Разгибание рук с гирей из-за головы сидя', category: 'strength',
          primary_muscles: ['triceps'], secondary_muscles: ['delts_front'], equipment: ['kettlebell'],
          start_position: 'Сидя на стуле, спина прямая, стопы на полу. Гиря двумя руками за рога над головой, локти направлены вперёд-вверх.',
          steps: ['Медленно опустите гирю за голову, сгибая только локти.', 'Локти остаются у головы и не расходятся в стороны.', 'Выпрямите руки до конца, не прогибаясь в пояснице.'],
          breathing: 'Вдох — опускание, выдох — разгибание.',
          mistakes: ['Локти расходятся в стороны', 'Прогиб в пояснице', 'Рывок гирей вверх'],
          precautions: ['При дискомфорте в локтях или плечах — остановитесь и выберите отжимания узким хватом.', 'С гирей 12 кг может быть тяжело: начните с 6–8 повторов.'],
          easier: 'Отжимания узким хватом от опоры.', easier_id: 'close_push_up', harder: 'Медленное опускание за 3 секунды.', harder_id: null,
          per_side: null, measure: ['reps', 'kg'], rest_sec: [60, 90], level: 2, min_kg_note: `Минимальная гиря ${bell} кг — для начала может быть тяжело.`, alternatives: ['close_push_up'],
        },
      },
      {
        type: 'workout_template_create',
        reason: 'Третья силовая с упором на плечи, спину и руки.',
        effective_from: mon,
        template: {
          id: 'strength_c', name: 'Силовая В: верх тела', template_type: 'strength', duration_min: [30, 40], rest_sec: [60, 90],
          description: 'Плечи, спина, грудь и руки. Без работы до отказа: заканчивайте подход, когда в запасе 2–3 повтора.',
          items: [
            { exercise_id: 'warmup_stepper', sets: 1, minutes: 5 },
            { exercise_id: 'kb_row', sets: 3, reps: 10, weight_kg: bell, rir: [2, 3], rest_sec: [60, 90] },
            { exercise_id: 'close_push_up', sets: 3, reps: 8, tempo: '3-0-1-0', easier: { exercise_id: 'incline_push_up', note: 'От опоры, если 8 повторов с прямым телом не получаются' } },
            { exercise_id: 'prone_y_raise', sets: 2, reps: 12 },
            { exercise_id: 'kb_overhead_triceps', sets: 2, reps: 8, weight_kg: bell, easier: { exercise_id: 'close_push_up', note: 'Если гиря тяжела' } },
            { exercise_id: 'iso_curl', sets: 2, seconds: 20, per_side: 'руку' },
          ],
        },
      },
      {
        type: 'workout_template_update',
        reason: 'Отжимания дались легко две тренировки подряд — +1 повтор, остальное без изменений.',
        template_id: 'strength_a', effective_from: mon,
        item_updates: [{ exercise_id: 'push_up', reps: 9 }],
      },
      {
        type: 'training_program',
        reason: 'Три силовые в неделю: А, Б, В; степпер вт/сб.',
        program: {
          id: `program_${mon.replace(/-/g, '')}`, name: '30 дней: А / Б / В', from: mon, to: addDays(mon, 29),
          schedule: [
            { weekday: 1, template_id: 'strength_a', time: '19:00' }, { weekday: 2, template_id: 'stepper', time: '19:00' },
            { weekday: 3, template_id: 'strength_b', time: '19:00' }, { weekday: 5, template_id: 'strength_c', time: '19:00' },
            { weekday: 6, template_id: 'stepper', time: '11:00' },
          ],
          rotation: [], note: 'Командировки и болезнь — плановый отдых, без переноса.',
        },
      },
      {
        type: 'calendar_training',
        reason: 'Пример замены одного дня: прогулка вместо силовой.',
        days: [{ date: addDays(mon, 11), template_id: 'recovery', note: 'Лёгкий день' }],
      },
      {
        type: 'recipe_create',
        reason: 'Новый гарнир — киноа; масса указана в готовом виде, приложение пересчитает в сухую.',
        products: [{
          id: 'u_quinoa', name: 'Киноа', category: 'Крупы', unit: 'g', nutrition_per_100g: { kcal: 368, protein_g: 14, fat_g: 6, carbs_g: 64, fiber_g: 7 },
          cooked_factor: 2.7, storage: 'pantry', shelf_days: 365, pack: { size: 500, label: '500 г' }, price_rub: 300,
        }],
        recipe: {
          id: 'u_quinoa_chicken', kind: 'main', title: 'Курица с киноа и брокколи', servings: 3,
          ingredients: [
            { product_id: 'u_quinoa', qty: 540, state: 'cooked' }, { product_id: 'chicken', qty: 450, state: 'raw' },
            { product_id: 'broccoli', qty: 400, state: 'raw' }, { product_id: 'oliveoil', qty: 15, state: 'raw' },
          ],
          steps: [
            { text: 'Промыть киноа, варить 15 минут в 2 частях воды, дать постоять под крышкой 5 минут.', equipment: 'плита', minutes: '20' },
            { text: 'Курицу нарезать, обжарить на масле 8–10 минут до готовности.', equipment: 'плита', minutes: '10' },
            { text: 'Брокколи потушить с курицей 5 минут под крышкой, соединить с киноа.', equipment: 'плита', minutes: '5' },
          ],
          time: { active_min: 25, total_min: 35 }, storage: { fridge_days: 3, freeze: true, freeze_months: 2, note: 'Порционно остудить' },
          nutrition_per_serving: null, cuisine: 'домашняя', tags: ['на работу'], equipment: ['плита'],
        },
      },
      {
        type: 'meal_plan',
        reason: 'Пример меню на 3 дня: готовка накануне, обеды и ужины из готовки.',
        weeks: [{
          title: 'Пример меню', cook_date: addDays(mon, -1), cook_time: '15:00', shop_date: addDays(mon, -1),
          days: [0, 1, 2].map((i) => ({
            date: addDays(mon, i),
            meals: {
              breakfast: { recipe_id: i === 1 ? 'b006' : 'b003', src: 'fresh' },
              lunch: { recipe_id: i === 2 ? 'u_quinoa_chicken' : 'm001', src: 'cook' },
              snack: { recipe_id: 's001', src: 'fresh' },
              dinner: { recipe_id: i === 0 ? 'u_quinoa_chicken' : 'm001', src: 'cook', add: i === 1 ? ['add-bread'] : [] },
            },
          })),
        }],
      },
      { type: 'nutrition_targets', reason: 'Цели по питанию без изменений калорийности.', kcal, protein_g: protein, fat_g: 70, carbs_g: null, fiber_g: 30 },
      { type: 'body_measurement_schedule', reason: 'Вес 3 раза в неделю, талия по понедельникам, остальное 1-го числа.', weigh: { enabled: true, weekdays: [1, 3, 5], time: '07:30' }, waist: { enabled: true, weekday: 1 }, measure: { enabled: true, day_of_month: 1 } },
      { type: 'photo_schedule', reason: 'Фотосессия раз в месяц.', enabled: true, day_of_month: 1 },
      { type: 'progression_rule', reason: 'Повышать после двух лёгких тренировок подряд.', rules: { easy_streak: 2, rep_step: 1 } },
    ],
  };
}
