// Быстрая проверка 3.0: экраны открываются без ошибок на копии данных пользователя (iPad альбом, iPhone).
// Запуск: node e2e/v3smoke.mjs (после npm run build)
import { chromium, devices } from 'playwright';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { startServer } from '../scripts/serve.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const shots = path.join(root, 'e2e/screens');
await fs.mkdir(shots, { recursive: true });
const PORT = 4381;
const server = await startServer(path.join(root, 'dist'), PORT);
const DATE = process.env.DATE ?? '2026-12-28';
const BASE = `http://localhost:${PORT}/?today=${DATE}`;
const fixture = JSON.parse(await fs.readFile(path.join(root, 'tests/fixtures/state_1.7.0_r1_2211.json'), 'utf8'));
// необязательно: тренировки с подходами для экрана «Мышцы» (EXTRA=1)
if (process.env.EXTRA) {
  const tplA = { id: 'strength_a', name: 'Силовая А', type: 'strength', durationMin: [25, 30], restSec: [60, 90], description: '', items: [
    { exerciseId: 'goblet_squat', sets: 2, reps: 8, kettlebellKg: 12 }, { exerciseId: 'kb_row', sets: 2, reps: 8, kettlebellKg: 12 }, { exerciseId: 'push_up', sets: 2, reps: 8 }, { exerciseId: 'plank', sets: 2, seconds: 20 }] };
  fixture.trainingLogs = fixture.trainingLogs ?? {};
  for (const d of ['2026-12-21', '2026-12-23', '2026-12-25']) fixture.trainingLogs[`train:${d}`] = { id: `train:${d}`, plannedDate: d, date: d, templateId: 'strength_a', templateVersionId: 'strength_a@seed', templateSnapshot: tplA, status: 'done',
    exercises: tplA.items.map((it, index) => ({ index, exerciseId: it.exerciseId, sets: [true, index !== 2], reps: [it.reps ?? it.seconds, it.reps ?? it.seconds], setLogs: [{ done: true, reps: it.reps ?? null, rpe: 2 }, { done: index !== 2, reps: it.reps ?? null, rpe: 3 }] })), updatedAt: `${d}T20:00:00.000Z` };
}
const VIEWPORTS = { 'ipad-landscape': { viewport: { width: 1180, height: 820 }, deviceScaleFactor: 1, hasTouch: true, isMobile: true }, iphone: { ...devices['iPhone 13'], deviceScaleFactor: 1 } };
const ROUTES = (process.env.ROUTES ?? 'week,training,exercises,exercise/kb_press_one_arm,exercise-edit/new,templates,template/strength_a,programs,progress,analysis,settings').split(',');
const browser = await chromium.launch();
let fail = 0;
for (const [name, opts] of Object.entries(VIEWPORTS)) {
  const ctx = await browser.newContext({ ...opts, locale: 'ru-RU', timezoneId: 'Europe/Moscow', serviceWorkers: 'block' });
  const p = await ctx.newPage();
  const errors = [];
  p.on('pageerror', (e) => errors.push(e.message));
  await p.goto(`${BASE}#/settings`);
  await p.waitForTimeout(300);
  await p.evaluate((fx) => new Promise((res, rej) => {
    const rq = indexedDB.open('god-v-forme');
    rq.onsuccess = () => { const db = rq.result; const names = Array.from(db.objectStoreNames); const tx = db.transaction(names, 'readwrite');
      for (const n of names) tx.objectStore(n).clear();
      for (const [k, v] of Object.entries(fx)) if (names.includes(k)) for (const r of (k === 'settings' || k === 'meta' ? [v] : Object.values(v))) tx.objectStore(k).put(r);
      tx.oncomplete = () => { db.close(); res(true); }; tx.onerror = () => rej(tx.error); };
    rq.onerror = () => rej(rq.error);
  }), fixture);
  await p.goto(`${BASE}&r=1#/today`);
  await p.reload();
  await p.waitForTimeout(800);
  for (const b of ['Понятно', 'Закрыть']) { const x = p.getByRole('button', { name: b }); if (await x.count()) await x.first().click().catch(() => {}); }
  for (const r of ROUTES) {
    errors.length = 0;
    await p.goto(`${BASE}#/${r}`);
    await p.waitForTimeout(500);
    const o = await p.evaluate(() => ({ sw: document.documentElement.scrollWidth, cw: document.documentElement.clientWidth, h1: document.querySelector('h1')?.textContent ?? '' }));
    const ok = errors.length === 0 && o.sw <= o.cw + 1;
    if (!ok) fail++;
    console.log(`${ok ? '✓' : '✗'} ${name} /${r} — «${o.h1}»${errors.length ? ` ошибки: ${errors.join(' | ')}` : ''}${o.sw > o.cw + 1 ? ` прокрутка ${o.sw}>${o.cw}` : ''}`);
    await p.screenshot({ path: path.join(shots, `v3-${name}-${r.replace(/\//g, '_')}.png`), fullPage: true });
  }
  await ctx.close();
}
await browser.close();
server.close();
process.exit(fail ? 1 : 0);
