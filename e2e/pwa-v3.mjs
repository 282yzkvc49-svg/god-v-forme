// Обновление установленного PWA 2.0 → 3.0 так, как это будет на iPad/iPhone пользователя, и откат сборки.
//  1. Стоит 2.0 (офлайн-кэш gvf-2.0.0-…), копия базы устройства, добавлены факты: вес, талия, тренировка с подходами,
//     отметка еды, фото (с файлом).
//  2. Выложена 3.0: при открытии — переход данных с резервной копией; все факты на месте; новые хранилища созданы.
//  3. Экраны 3.0 открываются; отчёт за месяц выгружается (9 файлов), пример plan_update.json из архива
//     проходит проверку и применяется через «Импорт плана», повторный импорт не создаёт дублей, импорт отменяется.
//  4. Без интернета открываются тренировки, справочник, мышечный баланс.
//  5. Откат сборки: выложена 2.0.1 — открывает базу 3.0, вес/тренировки/фото на месте.
//  6. Снова 3.0 — переход не повторяется, данные целы.
// Запуск: node e2e/pwa-v3.mjs (2.0.0 и 2.0.1 собираются из git один раз в .cache/)
import { chromium } from 'playwright';
import { execSync } from 'node:child_process';
import fs from 'node:fs/promises';
import { existsSync } from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const OLD = { version: '2.0.0', ref: '87a50a0' };
const RB = { version: '2.0.1', ref: 'release-2.0.1' };
const fixture = 'state_1.7.0_r1_2211.json';
const newDist = path.join(root, 'dist');
const shots = path.join(root, 'e2e/screens');
await fs.mkdir(shots, { recursive: true });
const NEW_VERSION = JSON.parse(await fs.readFile(path.join(root, 'package.json'), 'utf8')).version;
if (!existsSync(path.join(newDist, 'sw.js'))) execSync('node scripts/build.mjs', { cwd: root, stdio: 'inherit' });
async function buildRef(b) {
  const dist = path.join(root, '.cache', `dist-${b.version}`);
  if (existsSync(path.join(dist, 'sw.js'))) return dist;
  const wt = path.join(root, '.cache', `wt-build-${b.version}`);
  await fs.rm(wt, { recursive: true, force: true });
  execSync(`git worktree prune && git worktree add --detach "${wt}" ${b.ref}`, { cwd: root, stdio: 'inherit' });
  await fs.symlink(path.join(root, 'node_modules'), path.join(wt, 'node_modules')).catch(() => {});
  execSync('node scripts/build.mjs', { cwd: wt, stdio: 'inherit' });
  await fs.rm(dist, { recursive: true, force: true });
  await fs.cp(path.join(wt, 'dist'), dist, { recursive: true });
  execSync(`git worktree remove --force "${wt}"`, { cwd: root, stdio: 'inherit' });
  return dist;
}
const oldDist = await buildRef(OLD);
const rbDist = await buildRef(RB);

let serveDir = oldDist;
const types = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json', '.webmanifest': 'application/manifest+json', '.png': 'image/png', '.svg': 'image/svg+xml' };
const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://localhost');
  let file = path.join(serveDir, decodeURIComponent(url.pathname));
  const st = await fs.stat(file).catch(() => null);
  if (!st) { res.writeHead(404); res.end(); return; }
  if (st.isDirectory()) file = path.join(file, 'index.html');
  res.writeHead(200, { 'content-type': types[path.extname(file)] || 'application/octet-stream', 'cache-control': 'no-cache' });
  res.end(await fs.readFile(file));
});
const PORT = 4334;
await new Promise((r) => server.listen(PORT, r));
const BASE = `http://localhost:${PORT}/`;
const DAY = '2026-12-28';

const results = [];
let failures = 0;
const assert = (c, m) => { if (!c) throw new Error(m); };
const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport: process.env.PHONE ? { width: 390, height: 844 } : { width: 1180, height: 820 }, hasTouch: true, locale: 'ru-RU', timezoneId: 'Europe/Moscow', acceptDownloads: true });
ctx.setDefaultTimeout(15000);
const page = await ctx.newPage();
const errors = [];
page.on('pageerror', (e) => errors.push(`${path.basename(serveDir)}: ${e.message}`));
page.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) errors.push(m.text()); });
const go = async (h) => { await page.evaluate((x) => { location.hash = x; }, h); await page.waitForTimeout(400); };
const caches = () => page.evaluate(() => caches.keys());
const idb = (fn, arg) => page.evaluate(([src, a]) => new Promise((res, rej) => {
  const rq = indexedDB.open('god-v-forme');
  rq.onerror = () => rej(rq.error);
  rq.onsuccess = () => { const db = rq.result; const f = new Function('db', 'a', 'res', src); f(db, a, (x) => { db.close(); res(x); }); };
}), [fn, arg]);
const getAll = (store) => idb("if (!db.objectStoreNames.contains(a)) return res([]); const c = db.transaction(a).objectStore(a).getAll(); c.onsuccess = () => res(c.result);", store);
const count = async (store) => (await getAll(store)).length;
const stores = () => idb('res(Array.from(db.objectStoreNames))');
const version = async () => { await go('/settings'); const t = await page.locator('tr', { hasText: 'Версия' }).innerText(); return t.replace('Версия', '').trim(); };
const pick = (rows, f = () => true) => JSON.stringify(rows.filter(f).sort((x, y) => JSON.stringify(x).localeCompare(JSON.stringify(y))));
const switchTo = async (dir, ver, q) => {
  serveDir = dir;
  let keys = [];
  await page.goto(`${BASE}?${q}#/today`);
  for (let i = 0; i < 20; i++) {
    try {
      await page.waitForFunction(() => navigator.serviceWorker.getRegistration().then((r) => !r?.installing), null, { timeout: 5000 }).catch(() => {});
      await page.waitForTimeout(1500);
      keys = await caches();
      if (keys.length === 1 && keys[0].startsWith(`gvf-${ver}-`)) break;
      await page.reload();
    } catch { /* смена service worker перезагружает страницу */ }
  }
  await page.waitForLoadState('load');
  await page.locator('.page').first().waitFor();
  return keys;
};
async function step(name, fn) {
  try { await fn(); results.push(`✓ ${name}`); } catch (e) {
    failures++;
    await page.screenshot({ path: path.join(shots, `FAIL-pwa-v3-${results.length + 1}.png`), fullPage: true }).catch(() => {});
    results.push(`✗ ${name}\n    ${String(e?.message || e).split('\n').slice(0, 6).join('\n    ')}`);
  }
}

let hist = {};
await step(`Установлена ${OLD.version}: копия базы устройства + вес, талия, тренировка с подходами, отметка еды, фото`, async () => {
  await page.goto(`${BASE}?today=2026-12-20#/today`);
  await page.evaluate(() => navigator.serviceWorker.ready);
  await page.reload();
  await page.waitForFunction(() => !!navigator.serviceWorker.controller);
  const fx = JSON.parse(await fs.readFile(path.join(root, 'tests/fixtures', fixture), 'utf8'));
  await idb(`const names = Array.from(db.objectStoreNames); const tx = db.transaction(names, 'readwrite');
    for (const n of names) tx.objectStore(n).clear();
    for (const [k, v] of Object.entries(a)) if (names.includes(k)) for (const r of (k === 'settings' || k === 'meta' ? [v] : Object.values(v))) tx.objectStore(k).put(r);
    tx.oncomplete = () => res(true);`, fx);
  await page.reload();
  await page.locator('.page').first().waitFor();
  // 2.0 переводит данные при запуске; закрываем отчёт «Что изменилось»
  const ok = page.getByRole('button', { name: 'Понятно' });
  if (await ok.count()) await ok.first().click();
  assert((await version()).startsWith(OLD.version), 'версия 2.0');
  assert((await getAll('meta'))[0].dataVersion === 10, 'данные 2.0');
  // факты пользователя
  await idb(`const tx = db.transaction(['weights', 'measurements', 'trainingLogs', 'taskStatus', 'photos', 'photoBlobs'], 'readwrite');
    tx.objectStore('weights').put({ id: 'w-dec', date: '2026-12-19', kg: 101.8, note: null, createdAt: '2026-12-19T05:30:00.000Z' });
    tx.objectStore('measurements').put({ id: 'm-dec', date: '2026-12-19', waistCm: 104.5, createdAt: '2026-12-19T05:35:00.000Z' });
    tx.objectStore('trainingLogs').put({ id: 'train:2026-12-16', plannedDate: '2026-12-16', date: '2026-12-16', templateId: 'strength_b', templateVersionId: 'strength_b@seed', templateSnapshot: null, status: 'done', feeling: 'ok', note: 'тест',
      exercises: [{ index: 1, exerciseId: 'kb_rdl', sets: [true, true], reps: [10, 9], weightKg: 16, difficulty: 'ok' }], updatedAt: '2026-12-16T20:00:00.000Z' });
    tx.objectStore('taskStatus').put({ taskId: 'meal:2026-12-19:breakfast', date: '2026-12-19', kind: 'meal', status: 'done', updatedAt: '2026-12-19T07:00:00.000Z' });
    const blob = new Blob([new Uint8Array([255, 216, 255, 217])], { type: 'image/jpeg' });
    tx.objectStore('photos').put({ id: 'ph-dec', date: '2026-12-19', pose: 'front', width: 10, height: 10, bytes: 4, type: 'image/jpeg', createdAt: '2026-12-19T06:00:00.000Z' });
    tx.objectStore('photoBlobs').put({ id: 'ph-dec', full: blob, thumb: blob });
    tx.oncomplete = () => res(true);`);
  hist = {
    weights: pick(await getAll('weights')), trainingLogs: pick(await getAll('trainingLogs')), taskStatus: pick(await getAll('taskStatus')),
    photos: pick(await getAll('photos')), photoBlobs: await count('photoBlobs'), trips: pick(await getAll('trips')), stock: pick(await getAll('stock')),
    waist: pick((await getAll('measurements')).map((m) => ({ id: m.id, date: m.date, cm: m.waistCm }))), backups: await count('backups'),
    pastDays: pick(await getAll('planDays'), (d) => d.date < '2026-12-28'), weekly: JSON.stringify((await getAll('settings'))[0].weekly),
  };
  await page.screenshot({ path: path.join(shots, '40-pwa-v3-before.png'), fullPage: true });
});

await step(`Выложена ${NEW_VERSION}: переход данных с резервной копией; факты на месте; новые хранилища`, async () => {
  const keys = await switchTo(newDist, NEW_VERSION, `today=${DAY}`);
  assert(keys.length === 1 && keys[0].startsWith(`gvf-${NEW_VERSION}-`), `только новый кэш: ${keys}`);
  assert((await version()).startsWith(NEW_VERSION), 'версия 3.0');
  assert((await getAll('meta'))[0].dataVersion === 11, 'данные 3.0');
  const names = await stores();
  for (const s of ['exercises', 'programs', 'trainingPlan', 'wellbeing', 'sickPeriods', 'customRecipes', 'customProducts']) assert(names.includes(s), `хранилище ${s}`);
  const backups = await getAll('backups');
  const v3 = backups.filter((b) => b.id.startsWith('v3-'));
  assert(v3.length === 1 && backups.length === hist.backups + 1, `копия перехода: ${backups.map((b) => b.id)}`);
  assert(pick(v3[0].stores.weights) === hist.weights && pick(v3[0].stores.trainingLogs) === hist.trainingLogs, 'в копии — данные до перехода');
  assert(pick(await getAll('weights')) === hist.weights, 'вес — без изменений');
  assert(pick(await getAll('trainingLogs')) === hist.trainingLogs, 'тренировки и подходы — без изменений');
  assert(pick(await getAll('taskStatus')) === hist.taskStatus, 'отметки — без изменений');
  assert(pick(await getAll('photos')) === hist.photos && (await count('photoBlobs')) === hist.photoBlobs, 'фото — без изменений');
  assert(pick(await getAll('trips')) === hist.trips && pick(await getAll('stock')) === hist.stock, 'командировки и запасы — без изменений');
  assert(pick(await getAll('planDays'), (d) => d.date < '2026-12-28') === hist.pastDays, 'прошедшие дни — без изменений');
  const ms = await getAll('measurements');
  assert(pick(ms.map((m) => ({ id: m.id, date: m.date, cm: m.waistCm }))) === hist.waist, 'талия — те же значения');
  assert(ms.every((m) => m.kind === 'waist' && m.value === m.waistCm), 'талия в формате 3.0');
  assert(JSON.stringify((await getAll('settings'))[0].weekly) === hist.weekly, 'недели питания — без изменений');
  const b = await count('backups');
  await page.reload();
  await page.locator('.page').first().waitFor();
  assert(await count('backups') === b, 'переход однократный');
  await page.screenshot({ path: path.join(shots, '41-pwa-v3-after.png'), fullPage: true });
});

await step('Экраны 3.0: тренировки, справочник, шаблоны, программы, прогресс (вес, параметры, фото, мышцы, самочувствие), настройки', async () => {
  for (const [h, name] of [['/training', 'Тренировки'], ['/exercises', 'Справочник упражнений'], ['/templates', 'Шаблоны тренировок'], ['/programs', 'Программы на период'], ['/progress?tab=weight', 'Прогресс'], ['/progress?tab=params', 'Прогресс'], ['/progress?tab=photos', 'Прогресс'], ['/progress?tab=muscles', 'Прогресс'], ['/progress?tab=wellbeing', 'Прогресс'], ['/settings', 'Настройки']]) {
    await go(h);
    await page.getByRole('heading', { name, exact: true }).first().waitFor();
  }
  await go('/progress?tab=muscles');
  await page.locator('.bodymap svg').first().waitFor();
  await go('/progress?tab=params');
  await page.getByText('104,5 см').first().waitFor();
});

let example = null;
await step('Отчёт за месяц: архив из 9 файлов без фото (выключено по умолчанию); пример plan_update.json из архива', async () => {
  await go('/analysis?tab=report');
  await page.getByRole('button', { name: 'Этот месяц', exact: true }).click();
  await page.getByRole('button', { name: /Выгрузить отчёт за месяц \(без фото\)/ }).click();
  await page.getByRole('heading', { name: 'Отчёт готов' }).waitFor({ timeout: 30000 });
  const dl = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Сохранить или поделиться' }).click();
  const file = await dl;
  const zipPath = path.join(root, '.cache', file.suggestedFilename());
  await file.saveAs(zipPath);
  const JSZip = (await import('jszip')).default;
  const zip = await JSZip.loadAsync(await fs.readFile(zipPath));
  const names = Object.keys(zip.files).sort();
  assert(names.length === 9 && !names.some((n) => n.startsWith('photos/')), `файлы: ${names.join(', ')}`);
  const rep = JSON.parse(await zip.file('monthly_report.json').async('string'));
  assert(rep.facts && rep.plan && rep.computed && rep.missing, 'разделы отчёта');
  assert(rep.facts.weights.some((w) => w.kg === 101.8), 'вес 19.12 в отчёте');
  example = await zip.file('plan_update_example.json').async('string');
});

await step('Импорт примера из архива: просмотр «Было → Станет», применение целиком, данные в базе; повтор — без дублей; отмена', async () => {
  assert(example, 'пример из архива');
  await go('/analysis?tab=import');
  await page.getByRole('button', { name: 'Вставить текст JSON' }).click();
  await page.getByLabel('Текст plan_update.json').fill(example);
  await page.getByRole('button', { name: 'Проверить' }).click();
  await page.getByRole('heading', { name: 'Было → Станет' }).waitFor();
  await page.screenshot({ path: path.join(shots, '42-pwa-v3-import-preview.png'), fullPage: true });
  const facts0 = { w: pick(await getAll('weights')), t: pick(await getAll('trainingLogs')), s: pick(await getAll('taskStatus')), p: pick(await getAll('photos')) };
  const backups0 = await count('backups');
  await page.getByRole('button', { name: 'Применить всё' }).click();
  await page.waitForTimeout(1500);
  assert((await getAll('exercises')).some((e) => e.id === 'kb_overhead_triceps'), 'новое упражнение');
  assert((await getAll('templateVersions')).some((v) => v.templateId === 'strength_c'), 'силовая В');
  assert((await count('programs')) === 1, 'программа на 30 дней');
  assert((await count('customRecipes')) === 1, 'рецепт');
  assert((await count('backups')) === backups0 + 1, 'резервная копия перед импортом');
  assert(pick(await getAll('weights')) === facts0.w && pick(await getAll('trainingLogs')) === facts0.t && pick(await getAll('taskStatus')) === facts0.s && pick(await getAll('photos')) === facts0.p, 'факты не изменились');
  // повтор
  await go('/analysis?tab=import');
  const area = page.getByLabel('Текст plan_update.json');
  if (!(await area.count())) await page.getByRole('button', { name: 'Вставить текст JSON' }).click();
  await page.getByLabel('Текст plan_update.json').fill(example);
  await page.getByRole('button', { name: 'Проверить' }).click();
  await page.getByText('Файл не принят — ничего не изменено').waitFor();
  assert((await count('programs')) === 1 && (await getAll('exercises')).filter((e) => e.id === 'kb_overhead_triceps').length === 1, 'без дублей');
  // отмена
  await go('/analysis?tab=history');
  page.once('dialog', (d) => d.accept());
  await page.getByRole('button', { name: 'Отменить импорт' }).first().click();
  await page.waitForTimeout(1500);
  assert((await count('programs')) === 0 && !(await getAll('exercises')).some((e) => e.id === 'kb_overhead_triceps'), 'импорт отменён');
  assert(pick(await getAll('weights')) === facts0.w && pick(await getAll('trainingLogs')) === facts0.t, 'факты после отмены на месте');
});

await step('Без интернета: тренировки, справочник, мышечный баланс', async () => {
  await ctx.setOffline(true);
  await page.reload();
  await page.locator('.page').first().waitFor();
  await go('/exercises');
  await page.getByRole('heading', { name: 'Справочник упражнений' }).waitFor();
  await go('/exercise/kb_press_one_arm');
  await page.getByText('Безопасные альтернативы').waitFor();
  await go('/progress?tab=muscles');
  await page.locator('.bodymap svg').first().waitFor();
  await page.screenshot({ path: path.join(shots, '43-pwa-v3-offline.png'), fullPage: true });
  await ctx.setOffline(false);
});

await step(`Откат сборки: выложена ${RB.version} — открывает базу 3.0, вес, тренировки и фото на месте`, async () => {
  const keys = await switchTo(rbDist, RB.version, `today=${DAY}`);
  assert(keys.length === 1 && keys[0].startsWith(`gvf-${RB.version}-`), `кэш 2.0.1: ${keys}`);
  assert((await version()).startsWith(RB.version), 'версия 2.0.1');
  assert(pick(await getAll('weights')) === hist.weights && pick(await getAll('trainingLogs')) === hist.trainingLogs, 'вес и тренировки');
  await go('/progress');
  await page.getByText('101,8').first().waitFor();
  await go('/week');
  await page.locator('a.week-card').first().waitFor();
  await page.screenshot({ path: path.join(shots, '44-pwa-v3-rollback-201.png'), fullPage: true });
});

await step(`Снова ${NEW_VERSION}: переход не повторяется (копия одна), данные целы`, async () => {
  const keys = await switchTo(newDist, NEW_VERSION, `today=${DAY}`);
  assert(keys.length === 1 && keys[0].startsWith(`gvf-${NEW_VERSION}-`), `кэш 3.0: ${keys}`);
  assert((await getAll('backups')).filter((b) => b.id.startsWith('v3-')).length === 1, 'копия перехода одна');
  assert((await getAll('meta'))[0].dataVersion === 11, 'данные 3.0');
  assert(pick(await getAll('weights')) === hist.weights && pick(await getAll('photos')) === hist.photos, 'вес и фото');
  await go('/training');
  await page.getByRole('heading', { name: 'Тренировки', exact: true }).waitFor();
});

await step('Нет ошибок на страницах', async () => { assert(errors.length === 0, errors.slice(0, 3).join(' | ')); });

await browser.close();
server.close();
console.log(results.join('\n'));
console.log(failures ? `\nПровалено: ${failures}` : `\nОбновление ${OLD.version} → ${NEW_VERSION}, импорт, отмена и откат сборки проверены`);
process.exit(failures ? 1 : 0);
