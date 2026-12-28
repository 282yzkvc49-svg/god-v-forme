// Версия 3.0 на копии данных пользователя (состояние 22.11 → переход при запуске 28.12): подходы с подробностями,
// пропуск упражнения из-за боли, замер талии, дневник самочувствия, своё упражнение, свой шаблон, программа, болезнь
// и адаптация, «съел другое». Всё сверяется с базой. Экраны 3.0 — без выхода за край на iPad (альбом и портрет)
// и iPhone (портрет и альбом). Запуск: node e2e/v3.mjs (после npm run build)
import { chromium, devices } from 'playwright';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { startServer } from '../scripts/serve.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const shots = path.join(root, 'e2e/screens');
await fs.mkdir(shots, { recursive: true });
const PORT = 4373;
const server = await startServer(path.join(root, 'dist'), PORT);
const DAY = '2026-12-28';
const BASE = `http://localhost:${PORT}/?today=${DAY}`;
const fixture = JSON.parse(await fs.readFile(path.join(root, 'tests/fixtures/state_1.7.0_r1_2211.json'), 'utf8'));
const VIEWPORTS = {
  'ipad-landscape': { viewport: { width: 1180, height: 820 }, deviceScaleFactor: 1, hasTouch: true, isMobile: true },
  'ipad-portrait': { viewport: { width: 820, height: 1180 }, deviceScaleFactor: 1, hasTouch: true, isMobile: true },
  iphone: { ...devices['iPhone 13'], deviceScaleFactor: 1 },
  'iphone-landscape': { ...devices['iPhone 13 landscape'], deviceScaleFactor: 1 },
};
const FULL = new Set(['ipad-landscape', 'iphone']); // полный сценарий; на остальных — экраны и вёрстка
const ROUTES = ['/today', '/training', `/workout/train%3A${DAY}`, '/exercises', '/exercise/kb_press_one_arm', '/exercise-edit/new', '/templates', '/template/strength_a', '/programs',
  '/progress?tab=weight', '/progress?tab=params', '/progress?tab=photos', '/progress?tab=muscles', '/progress?tab=wellbeing', '/progress?tab=nutrition', `/day/${DAY}`, '/analysis?tab=report', '/analysis?tab=import', '/settings'];
const only = process.env.VP ? [process.env.VP] : Object.keys(VIEWPORTS);
const results = [];
let failures = 0;
const assert = (c, m) => { if (!c) throw new Error(m); };
const browser = await chromium.launch();

for (const name of only) {
  const ctx = await browser.newContext({ ...VIEWPORTS[name], locale: 'ru-RU', timezoneId: 'Europe/Moscow', serviceWorkers: 'block' });
  ctx.setDefaultTimeout(10000);
  const p = await ctx.newPage();
  const errors = [];
  p.on('pageerror', (e) => errors.push(e.message));
  const go = async (h) => { await p.evaluate((x) => { location.hash = x; }, h); await p.waitForTimeout(350); };
  const getAll = (store) => p.evaluate((s) => new Promise((res) => { const rq = indexedDB.open('god-v-forme'); rq.onsuccess = () => { const db = rq.result; const c = db.transaction(s).objectStore(s).getAll(); c.onsuccess = () => { db.close(); res(c.result); }; }; }), store);
  const noOverflow = async (where) => {
    const o = await p.evaluate(() => ({ sw: document.documentElement.scrollWidth, cw: document.documentElement.clientWidth }));
    assert(o.sw <= o.cw + 1, `${where}: горизонтальная прокрутка ${o.sw} > ${o.cw}`);
  };
  const step = async (title, fn) => {
    try { await fn(); results.push(`✓ ${name}: ${title}`); } catch (e) {
      failures++;
      await p.screenshot({ path: path.join(shots, `FAIL-v3-${name}-${results.length + 1}.png`), fullPage: true }).catch(() => {});
      results.push(`✗ ${name}: ${title}\n    ${String(e?.message || e).split('\n').slice(0, 4).join('\n    ')}`);
    }
  };
  await p.goto(`${BASE}#/settings`);
  await p.waitForTimeout(300);
  await p.evaluate((fx) => new Promise((res, rej) => {
    const rq = indexedDB.open('god-v-forme');
    rq.onerror = () => rej(rq.error);
    rq.onsuccess = () => { const db = rq.result; const names = Array.from(db.objectStoreNames); const tx = db.transaction(names, 'readwrite');
      for (const n of names) tx.objectStore(n).clear();
      for (const [k, v] of Object.entries(fx)) if (names.includes(k)) for (const r of (k === 'settings' || k === 'meta' ? [v] : Object.values(v))) tx.objectStore(k).put(r);
      tx.oncomplete = () => { db.close(); res(true); }; tx.onerror = () => rej(tx.error); };
  }), fixture);
  await p.goto(`${BASE}&r=1#/today`);
  await p.reload();
  await p.waitForTimeout(800);
  for (const b of ['Понятно']) { const x = p.getByRole('button', { name: b }); if (await x.count()) await x.first().click().catch(() => {}); }

  await step('экраны 3.0 без выхода за край', async () => {
    for (const r of ROUTES) {
      await go(r);
      await p.locator('.page').first().waitFor();
      await noOverflow(r);
      await p.screenshot({ path: path.join(shots, `50-v3-${name}-${r.replace(/[/?=%]/g, '_')}.png`), fullPage: true });
    }
  });

  if (FULL.has(name)) {
    await step('тренировка: подход с подробностями (повторы, гиря, RIR, сложность) — в базе; плановые значения не подставлены', async () => {
      await go(`/workout/train%3A${DAY}`);
      const card = p.locator('.ex-card').nth(1);
      await card.getByRole('button', { name: /^Подход 1/ }).click();
      await card.getByRole('button', { name: 'Подробнее по подходам' }).click();
      await card.getByLabel('Подход 1: повторов', { exact: true }).fill('9');
      await card.getByRole('group', { name: 'Подход 1: гиря' }).getByRole('button', { name: '16 кг' }).click();
      await card.getByRole('group', { name: 'Подход 1: повторов в запасе' }).getByRole('button', { name: '2', exact: true }).click();
      await card.getByRole('group', { name: 'Подход 1: сложность' }).getByTitle('Нормально', { exact: true }).click();
      await noOverflow('подробности подходов');
      await p.screenshot({ path: path.join(shots, `51-v3-${name}-sets.png`), fullPage: true });
      const log = (await getAll('trainingLogs')).find((l) => l.id === `train:${DAY}`);
      const el = log.exercises.find((e) => e.index === 1);
      assert(el.setLogs[0].done && el.setLogs[0].reps === 9 && el.setLogs[0].kg === 16 && el.setLogs[0].rir === 2 && el.setLogs[0].rpe === 3, JSON.stringify(el.setLogs));
      assert(!el.sets[1] && (el.reps?.[1] ?? null) === null, 'второй подход не отмечен и не заполнен планом');
    });
    await step('пропуск упражнения из-за боли — тренировка продолжается', async () => {
      const card = p.locator('.ex-card').nth(3);
      await card.getByRole('button', { name: 'Пропустить упражнение' }).click();
      await p.getByRole('group', { name: 'Где' }).getByRole('button', { name: 'Плечи' }).click();
      await p.getByRole('dialog').getByRole('button', { name: 'Пропустить', exact: true }).click();
      await card.getByText(/Упражнение пропущено из-за боли \(плечи\)/).waitFor();
      const log = (await getAll('trainingLogs')).find((l) => l.id === `train:${DAY}`);
      assert(log.exercises.find((e) => e.index === 3).skipped === 'pain' && log.status === 'in_progress', `статус ${log.status}`);
    });
    await step('замер талии через «Мои параметры» — формат 3.0 и совместимость (waistCm)', async () => {
      await go('/progress?tab=params');
      await p.locator('.param', { hasText: 'Талия' }).click();
      await p.getByLabel('Значение, см').fill('103,5');
      await p.getByRole('button', { name: 'Добавить' }).click();
      await p.waitForTimeout(300);
      const m = (await getAll('measurements')).find((x) => x.date === DAY);
      assert(m && m.kind === 'waist' && m.value === 103.5 && m.waistCm === 103.5, JSON.stringify(m));
      await noOverflow('лист параметра');
      await p.keyboard.press('Escape');
    });
    await step('дневник самочувствия с экрана «Сегодня»', async () => {
      await go('/today');
      await p.getByRole('button', { name: 'Заполнить' }).click();
      await p.getByLabel('Сон, часов').fill('7');
      await p.getByRole('group', { name: 'Энергия' }).getByRole('button', { name: '4' }).click();
      await p.getByLabel('Колени: интенсивность').fill('3');
      await noOverflow('дневник');
      await p.getByRole('button', { name: 'Сохранить' }).click();
      const w = (await getAll('wellbeing')).find((x) => x.date === DAY);
      assert(w && w.sleepHours === 7 && w.energy === 4 && w.pains.some((x) => x.area === 'knees' && x.intensity === 3), JSON.stringify(w));
    });
    await step('своё упражнение в справочнике (в программу само не попадает)', async () => {
      await go('/exercise-edit/new');
      await p.getByLabel('Название').fill('Тяга гири к подбородку');
      await p.getByRole('button', { name: 'Средние дельты' }).first().click();
      await p.getByRole('button', { name: 'Гиря', exact: true }).click();
      await p.getByLabel('Как выполнять — по шагу на строке').fill('Стоя, гиря в обеих руках\nПоднять к подбородку, локти выше кистей\nМедленно опустить');
      await p.getByRole('button', { name: 'Сохранить' }).click();
      await p.getByRole('heading', { name: 'Тяга гири к подбородку' }).waitFor();
      const ex = (await getAll('exercises')).find((e) => e.name === 'Тяга гири к подбородку');
      assert(ex && ex.source === 'user' && ex.primary.includes('delts_side') && ex.equipment.includes('kettlebell'), JSON.stringify(ex));
      const tv = await getAll('templateVersions');
      assert(!tv.some((v) => v.template.items.some((i) => i.exerciseId === ex.id)), 'не добавлено в шаблоны');
    });
    await step('свой шаблон: добавить упражнения, сохранить с завтрашнего дня', async () => {
      await go('/templates');
      await p.getByRole('button', { name: 'Новый шаблон' }).click();
      await p.getByLabel('Название').fill('Силовая Г: плечи');
      for (const n of ['Тяга гири к подбородку', 'Отжимания']) {
        await p.getByRole('button', { name: 'Добавить упражнение' }).click();
        await p.getByRole('dialog').getByRole('button', { name: new RegExp(`^${n}`) }).first().click();
      }
      await noOverflow('редактор шаблона');
      await p.screenshot({ path: path.join(shots, `52-v3-${name}-template.png`), fullPage: true });
      await p.getByRole('button', { name: 'Сохранить' }).click();
      await p.getByRole('heading', { name: 'Шаблоны тренировок' }).waitFor();
      const tv = (await getAll('templateVersions')).find((v) => v.template.name === 'Силовая Г: плечи');
      assert(tv && tv.source === 'user' && tv.effectiveFrom === '2026-12-29' && tv.template.items.length === 2, JSON.stringify(tv?.effectiveFrom));
    });
    await step('программа на период: пн/ср/пт', async () => {
      await go('/programs');
      await p.getByRole('button', { name: 'Новая программа' }).click();
      await p.getByLabel('пн: тренировка').selectOption('strength_a');
      await p.getByLabel('ср: тренировка').selectOption('strength_b');
      await p.getByLabel('пт: тренировка').selectOption({ label: 'Силовая Г: плечи' });
      await noOverflow('программа');
      await p.getByRole('dialog').getByRole('button', { name: 'Сохранить' }).click();
      await p.waitForTimeout(300);
      const pr = await getAll('programs');
      assert(pr.length === 1 && pr[0].schedule.length === 3, JSON.stringify(pr));
    });
    await step('болезнь: пауза → выздоровел → адаптационная неделя по выбору', async () => {
      await go('/training');
      await p.getByRole('button', { name: 'Заболел(а) — пауза' }).click();
      await p.getByText(/тренировки на паузе/).first().waitFor();
      assert((await getAll('sickPeriods')).length === 1, 'болезнь записана');
      p.once('dialog', (d) => d.accept());
      await p.getByRole('button', { name: 'Я выздоровел(а)' }).click();
      await p.waitForTimeout(400);
      const s = (await getAll('settings'))[0];
      assert((s.adaptations ?? []).length === 1, 'адаптационная неделя');
      const sp = (await getAll('sickPeriods'))[0];
      assert(sp.to && sp.to >= sp.from, JSON.stringify(sp));
    });
    await step('«Съел другое»: фактические КБЖУ, порция из плана не списана как съеденная', async () => {
      await go(`/day/${DAY}`);
      await p.getByRole('button', { name: 'Съел другое' }).first().click();
      await p.getByLabel('Что съели').fill('Суп в кафе');
      await p.getByRole('dialog').getByLabel('Ккал').fill('450');
      await p.getByRole('dialog').getByRole('button', { name: 'Сохранить' }).click();
      await p.getByText(/Фактически съедено: Суп в кафе/).first().waitFor();
      const t = (await getAll('taskStatus')).find((x) => x.actual?.title === 'Суп в кафе');
      assert(t && t.status === 'skipped' && t.actual.kcal === 450, JSON.stringify(t));
      await go('/progress?tab=nutrition');
      await p.getByRole('heading', { name: 'КБЖУ: план и факт' }).waitFor();
    });
  }
  await step('нет ошибок на страницах', async () => { assert(errors.length === 0, errors.slice(0, 3).join(' | ')); });
  await ctx.close();
}
await browser.close();
server.close();
console.log(results.join('\n'));
console.log(failures ? `\nПровалено: ${failures}` : '\nВерсия 3.0 проверена');
process.exit(failures ? 1 : 0);
