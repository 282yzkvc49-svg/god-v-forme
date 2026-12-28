// Версия 3.0: синхронизация справочников с данными (свои рецепты, ингредиенты, цели по питанию).
// Вызывается из store.emit() при каждом изменении данных; в тестах — явно.
import type { AppData } from '../state/types';

type Hook = (data: AppData) => void;
const hooks: Hook[] = [];
/** Модули регистрируют свои синхронизации (без циклических импортов в store). */
export function onSync(h: Hook): void { hooks.push(h); }
export function syncRuntime(data: AppData): void { for (const h of hooks) h(data); }
