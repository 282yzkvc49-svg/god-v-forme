// Тонкая обёртка над IndexedDB с версионными миграциями схемы.
// Каждая новая версия схемы — новый шаг в MIGRATIONS; старые шаги не меняются,
// поэтому данные пользователя переживают обновления приложения.
import { STORE_KEYS } from './types';

// предварительный просмотр версии работает на своей базе и не видит данные установленного приложения
export const DB_NAME = typeof __PREVIEW__ !== 'undefined' && __PREVIEW__ ? 'god-v-forme-preview' : 'god-v-forme';
export const DB_VERSION = 4;

type Migration = (db: IDBDatabase, tx: IDBTransaction) => void;

const MIGRATIONS: Record<number, Migration> = {
  1: (db) => {
    for (const [name, keyPath] of Object.entries(STORE_KEYS)) {
      if (!db.objectStoreNames.contains(name)) db.createObjectStore(name, { keyPath });
    }
  },
  // v2: хранилище командировок
  2: (db) => {
    for (const [name, keyPath] of Object.entries(STORE_KEYS)) {
      if (!db.objectStoreNames.contains(name)) db.createObjectStore(name, { keyPath });
    }
  },
  // v3: проверка товаров av.ru и замены; внутренние резервные копии перед обновлением меню
  3: (db) => {
    for (const [name, keyPath] of Object.entries(STORE_KEYS)) {
      if (!db.objectStoreNames.contains(name)) db.createObjectStore(name, { keyPath });
    }
  },
  // v4: учёт запасов продуктов и готовой еды
  4: (db) => {
    for (const [name, keyPath] of Object.entries(STORE_KEYS)) {
      if (!db.objectStoreNames.contains(name)) db.createObjectStore(name, { keyPath });
    }
  },
};

export type Op =
  | { store: string; put: any }
  | { store: string; del: IDBValidKey }
  | { store: string; clear: true };

function req<T>(r: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error);
  });
}

export function openDB(name = DB_NAME, version = DB_VERSION): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB недоступна'));
      return;
    }
    const r = indexedDB.open(name, version);
    let retried = false;
    r.onupgradeneeded = (ev) => {
      const db = r.result;
      const tx = r.transaction!;
      for (let v = (ev.oldVersion || 0) + 1; v <= version; v++) MIGRATIONS[v]?.(db, tx);
    };
    r.onsuccess = () => {
      const db = r.result;
      db.onversionchange = () => db.close();
      resolve(db);
    };
    r.onerror = (ev) => {
      // 2.0.1 (откат с версии 3.0): база уже новее — открыть её как есть; новые хранилища 3.0 просто не используются
      if (!retried && r.error?.name === 'VersionError') {
        retried = true;
        ev.preventDefault();
        const r2 = indexedDB.open(name);
        r2.onsuccess = () => { const db = r2.result; db.onversionchange = () => db.close(); resolve(db); };
        r2.onerror = () => reject(r2.error);
        return;
      }
      reject(r.error);
    };
    r.onblocked = () => reject(new Error('База данных занята другой вкладкой. Закройте другие окна приложения.'));
  });
}

export async function getAll<T = any>(db: IDBDatabase, store: string): Promise<T[]> {
  const tx = db.transaction(store, 'readonly');
  return req(tx.objectStore(store).getAll()) as Promise<T[]>;
}

export async function getOne<T = any>(db: IDBDatabase, store: string, key: IDBValidKey): Promise<T | undefined> {
  const tx = db.transaction(store, 'readonly');
  return req(tx.objectStore(store).get(key)) as Promise<T | undefined>;
}

/** Все операции — в одной транзакции: либо всё записалось, либо ничего. */
export function write(db: IDBDatabase, ops: Op[]): Promise<void> {
  if (!ops.length) return Promise.resolve();
  const stores = Array.from(new Set(ops.map((o) => o.store)));
  return new Promise((resolve, reject) => {
    const tx = db.transaction(stores, 'readwrite');
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error || new Error('Транзакция прервана'));
    for (const op of ops) {
      const os = tx.objectStore(op.store);
      if ('put' in op) os.put(op.put);
      else if ('del' in op) os.delete(op.del);
      else os.clear();
    }
  });
}

export function deleteDB(name = DB_NAME): Promise<void> {
  return new Promise((resolve, reject) => {
    const r = indexedDB.deleteDatabase(name);
    r.onsuccess = () => resolve();
    r.onerror = () => reject(r.error);
    r.onblocked = () => resolve();
  });
}
