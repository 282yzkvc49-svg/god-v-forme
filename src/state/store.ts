// Состояние приложения: всё (кроме самих фотографий) держим в памяти, каждое изменение
// сразу пишем в IndexedDB одной транзакцией. Фото (Blob) читаются из базы по запросу.
import '../domain/nutrition3'; // регистрация своих рецептов и ингредиентов (версия 3.0)
import { useSyncExternalStore } from 'react';
import { deleteDB, getAll, getOne, openDB, write, type Op } from './idb';
import { applyOps, dataMigrationOps, emptyData, seedOps, seedUpgradeOps } from './model';
import { RECORD_STORES, type AppData, type PhotoBlobRec } from './types';
import { applyProductSubs } from '../domain/catalog';
import { syncExercises } from '../domain/exercises';
import { syncRuntime } from '../domain/runtime';
import { localDate } from '../lib/dates';
import { today } from '../lib/clock';
import { nowStamp } from '../lib/util';

let db: IDBDatabase | null = null;
let data: AppData = emptyData();
const listeners = new Set<() => void>();

export type StorageMode = 'loading' | 'idb' | 'memory';
interface Status { mode: StorageMode; error: string | null; saveError: string | null; persisted: boolean | null }
let status: Status = { mode: 'loading', error: null, saveError: null, persisted: null };
const statusListeners = new Set<() => void>();

let subsRef: unknown = null;
let exRef: unknown = null;
function emit() {
  // подтверждённые замены товаров — сразу в справочник (рецепты, закупки, калорийность)
  if (data.avProducts !== subsRef) { subsRef = data.avProducts; applyProductSubs(data.avProducts); }
  // версия 3.0: свои упражнения, рецепты и ингредиенты — в справочники
  if (data.exercises !== exRef) { exRef = data.exercises; syncExercises(data.exercises); }
  syncRuntime(data);
  for (const l of listeners) l();
}
function setStatus(s: Partial<Status>) {
  status = { ...status, ...s };
  for (const l of statusListeners) l();
}

export function getData(): AppData {
  return data;
}

export function useApp(): AppData {
  return useSyncExternalStore((cb) => { listeners.add(cb); return () => listeners.delete(cb); }, () => data, () => data);
}

export function useStorageStatus(): Status {
  return useSyncExternalStore((cb) => { statusListeners.add(cb); return () => statusListeners.delete(cb); }, () => status, () => status);
}

/** Записать изменения: сначала в память (интерфейс отвечает сразу), затем в базу. */
export async function commit(ops: Op[]): Promise<void> {
  if (!ops.length) return;
  data = applyOps(data, ops);
  emit();
  if (!db) return;
  try {
    await write(db, ops);
    if (status.saveError) setStatus({ saveError: null });
  } catch (e: any) {
    setStatus({ saveError: `Не удалось сохранить: ${e?.message || e}` });
    throw e;
  }
}

/** Заменить всё состояние (восстановление из копии). */
export async function replaceAll(ops: Op[]): Promise<void> {
  const clearOps: Op[] = [...RECORD_STORES, 'settings', 'meta', 'photoBlobs'].map((store) => ({ store, clear: true as const }));
  let d = applyOps(emptyData(), ops);
  // копия из прежней версии приложения: те же миграции, что и при запуске
  const now = nowStamp();
  const up = d.meta ? seedUpgradeOps(d, now) : [];
  d = applyOps(d, up);
  applyProductSubs(d.avProducts);
  const mig = d.meta ? dataMigrationOps(d, today(), now, __APP_VERSION__) : [];
  d = applyOps(d, mig);
  d.ready = true;
  data = d;
  emit();
  if (db) await write(db, [...clearOps, ...ops, ...up, ...mig]);
}

export async function init(): Promise<void> {
  try {
    db = await openDB();
    const loaded: Record<string, any[]> = {};
    for (const s of [...RECORD_STORES, 'settings', 'meta']) loaded[s] = await getAll(db, s);
    let d = emptyData();
    const ops: Op[] = [];
    for (const [store, rows] of Object.entries(loaded)) for (const r of rows) ops.push({ store, put: r });
    d = applyOps(d, ops);
    const now = nowStamp();
    const extra: Op[] = [];
    if (!d.meta && typeof __PREVIEW__ !== 'undefined' && __PREVIEW__) {
      // предварительный просмотр: демо-копия данных на 22.11 (версия 1.7.0), дальше — обычные миграции при запуске
      const fx = (await import('../../tests/fixtures/state_1.7.0_r1_2211.json')).default as Record<string, any>;
      const seed: Op[] = [];
      for (const [k, v] of Object.entries(fx)) for (const r of k === 'settings' || k === 'meta' ? [v] : Object.values(v as object)) seed.push({ store: k, put: r });
      d = applyOps(d, seed);
      extra.push(...seed);
    }
    if (!d.meta) {
      extra.push(...seedOps(now, localDate()));
      d = applyOps(d, extra);
    } else {
      const up = seedUpgradeOps(d, now);
      d = applyOps(d, up);
      // замены товаров пользователя — до миграций: пересчёт плана идёт по заменённому справочнику
      applyProductSubs(d.avProducts);
      const mig = dataMigrationOps(d, today(), now, __APP_VERSION__);
      d = applyOps(d, mig);
      extra.push(...up, ...mig);
    }
    if (extra.length) await write(db, extra);
    d.ready = true;
    data = d;
    setStatus({ mode: 'idb', error: null });
    emit();
    requestPersistence();
  } catch (e: any) {
    // Без IndexedDB (например, особый режим браузера) — работаем в памяти и честно предупреждаем.
    let d = applyOps(emptyData(), seedOps(nowStamp(), localDate()));
    if (typeof __PREVIEW__ !== 'undefined' && __PREVIEW__) {
      const fx = (await import('../../tests/fixtures/state_1.7.0_r1_2211.json')).default as Record<string, any>;
      const seed: Op[] = [];
      for (const [k, v] of Object.entries(fx)) for (const r of k === 'settings' || k === 'meta' ? [v] : Object.values(v as object)) seed.push({ store: k, put: r });
      d = applyOps(emptyData(), seed);
      d = applyOps(d, dataMigrationOps(d, today(), nowStamp(), __APP_VERSION__));
    }
    d.ready = true;
    data = d;
    db = null;
    setStatus({ mode: 'memory', error: String(e?.message || e) });
    emit();
  }
}

async function requestPersistence() {
  try {
    if (navigator.storage?.persisted) {
      let p = await navigator.storage.persisted();
      if (!p && navigator.storage.persist) p = await navigator.storage.persist();
      setStatus({ persisted: p });
    }
  } catch {
    /* не критично */
  }
}

// ------------------------------------------------------------------ фотографии

export async function getPhotoBlob(id: string): Promise<PhotoBlobRec | undefined> {
  if (!db) return memoryBlobs.get(id);
  return getOne<PhotoBlobRec>(db, 'photoBlobs', id);
}

const memoryBlobs = new Map<string, PhotoBlobRec>();
export async function putPhotoBlob(rec: PhotoBlobRec, extra: Op[] = []): Promise<void> {
  if (!db) memoryBlobs.set(rec.id, rec);
  await commit([{ store: 'photoBlobs', put: rec }, ...extra]);
}

export async function getAllPhotoBlobs(): Promise<PhotoBlobRec[]> {
  if (!db) return Array.from(memoryBlobs.values());
  return getAll<PhotoBlobRec>(db, 'photoBlobs');
}

// кэш object URL миниатюр, чтобы не создавать заново при каждом рендере
const urlCache = new Map<string, string>();
export async function photoURL(id: string, kind: 'thumb' | 'full'): Promise<string | null> {
  const key = `${id}:${kind}`;
  const hit = urlCache.get(key);
  if (hit) return hit;
  const rec = await getPhotoBlob(id);
  if (!rec) return null;
  const url = URL.createObjectURL(kind === 'thumb' ? rec.thumb : rec.full);
  urlCache.set(key, url);
  return url;
}
export function forgetPhotoURL(id: string) {
  for (const kind of ['thumb', 'full']) {
    const key = `${id}:${kind}`;
    const u = urlCache.get(key);
    if (u) URL.revokeObjectURL(u);
    urlCache.delete(key);
  }
}

/** Полное удаление всех локальных данных (с последующей перезагрузкой страницы). */
export async function wipeEverything(): Promise<void> {
  if (db) {
    db.close();
    db = null;
  }
  await deleteDB();
}
