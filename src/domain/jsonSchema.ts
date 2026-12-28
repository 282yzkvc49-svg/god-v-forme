// Проверка данных по JSON Schema (подмножество draft 2020-12, достаточное для plan_update): type, const, enum,
// properties, required, additionalProperties, items, prefixItems, minItems, maxItems, minimum, maximum, minLength,
// maxLength, pattern, oneOf (с выбором ветки по полю "type"), anyOf, $ref на "#/$defs/…". Без внешних библиотек —
// приложение работает офлайн, файл проверяется на устройстве.

export type Schema = {
  $ref?: string; $defs?: Record<string, Schema>; type?: string | string[]; const?: unknown; enum?: unknown[];
  properties?: Record<string, Schema>; required?: string[]; additionalProperties?: boolean | Schema;
  items?: Schema; prefixItems?: Schema[]; minItems?: number; maxItems?: number;
  minimum?: number; maximum?: number; minLength?: number; maxLength?: number; pattern?: string;
  oneOf?: Schema[]; anyOf?: Schema[]; description?: string; title?: string; default?: unknown; examples?: unknown[];
  [k: string]: unknown;
};
export interface SchemaIssue { path: string; message: string }

const typeOf = (x: unknown): string => (x === null ? 'null' : Array.isArray(x) ? 'array' : typeof x === 'number' ? (Number.isInteger(x) ? 'integer' : 'number') : typeof x);
const fits = (t: string, x: unknown) => { const a = typeOf(x); return t === a || (t === 'number' && a === 'integer'); };
const TYPE_RU: Record<string, string> = { object: 'объект', array: 'список', string: 'текст', number: 'число', integer: 'целое число', boolean: 'true или false', null: 'null' };
const show = (x: unknown) => { const s = JSON.stringify(x); return s && s.length > 40 ? `${s.slice(0, 40)}…` : s; };

export function validateSchema(root: Schema, value: unknown, maxIssues = 60): SchemaIssue[] {
  const issues: SchemaIssue[] = [];
  const resolve = (s: Schema): Schema => {
    let cur = s, n = 0;
    while (cur.$ref && n++ < 20) {
      const m = /^#\/\$defs\/(.+)$/.exec(cur.$ref);
      const t = m ? root.$defs?.[m[1]] : undefined;
      if (!t) throw new Error(`схема: ссылка ${cur.$ref} не найдена`);
      cur = { ...t, ...Object.fromEntries(Object.entries(cur).filter(([k]) => k !== '$ref')) };
    }
    return cur;
  };
  const walk = (s0: Schema, x: unknown, path: string, out: SchemaIssue[]): void => {
    if (out.length >= maxIssues) return;
    const s = resolve(s0);
    const err = (message: string) => { out.push({ path, message }); };
    if (s.oneOf || s.anyOf) {
      const branches = (s.oneOf ?? s.anyOf)!.map(resolve);
      // выбор ветки по полю "type" (дискриминатор), иначе — первая подходящая
      if (x && typeof x === 'object' && !Array.isArray(x) && 'type' in (x as object)) {
        const t = (x as Record<string, unknown>).type;
        const hit = branches.find((b) => b.properties?.type?.const === t);
        if (hit) { walk(hit, x, path, out); return; }
        const allowed = branches.map((b) => b.properties?.type?.const).filter((c) => c !== undefined);
        if (allowed.length) { err(`неизвестный тип «${String(t).slice(0, 40)}». Допустимо: ${allowed.join(', ')}`); return; }
      }
      let best: SchemaIssue[] | null = null, ok = 0;
      for (const b of branches) {
        const tmp: SchemaIssue[] = [];
        walk(b, x, path, tmp);
        if (!tmp.length) { ok++; if (s.anyOf) return; }
        else if (!best || tmp.length < best.length) best = tmp;
      }
      if (s.oneOf && ok === 1) return;
      if (s.oneOf && ok > 1) { err('значение подходит сразу под несколько вариантов'); return; }
      if (best) out.push(...best.slice(0, 5));
      return;
    }
    if (s.type) {
      const ts = Array.isArray(s.type) ? s.type : [s.type];
      if (!ts.some((t) => fits(t, x))) { err(`ожидается ${ts.map((t) => TYPE_RU[t] ?? t).join(' или ')}, указано ${show(x)}`); return; }
    }
    if ('const' in s && JSON.stringify(s.const) !== JSON.stringify(x)) { err(`должно быть ${show(s.const)}`); return; }
    if (s.enum && !s.enum.some((e) => JSON.stringify(e) === JSON.stringify(x))) { err(`недопустимое значение ${show(x)}. Допустимо: ${s.enum.map((e) => show(e)).join(', ')}`); return; }
    if (typeof x === 'string') {
      if (s.minLength != null && x.length < s.minLength) err(s.minLength === 1 ? 'пустой текст' : `текст короче ${s.minLength} символов`);
      if (s.maxLength != null && x.length > s.maxLength) err(`текст длиннее ${s.maxLength} символов`);
      if (s.pattern && !new RegExp(s.pattern, 'u').test(x)) err(`«${x.slice(0, 40)}» не соответствует формату${s.description ? ` (${s.description})` : ''}`);
    }
    if (typeof x === 'number') {
      if (s.minimum != null && x < s.minimum) err(`число меньше ${s.minimum}`);
      if (s.maximum != null && x > s.maximum) err(`число больше ${s.maximum}`);
    }
    if (Array.isArray(x)) {
      if (s.minItems != null && x.length < s.minItems) err(s.minItems === 1 ? 'список пуст' : `в списке меньше ${s.minItems} элементов`);
      if (s.maxItems != null && x.length > s.maxItems) err(`в списке больше ${s.maxItems} элементов`);
      if (s.prefixItems) s.prefixItems.forEach((ps, i) => { if (i < x.length) walk(ps, x[i], `${path}[${i}]`, out); });
      if (s.items) x.forEach((y, i) => { if (!s.prefixItems || i >= s.prefixItems.length) walk(s.items!, y, `${path}[${i}]`, out); });
    }
    if (x && typeof x === 'object' && !Array.isArray(x)) {
      const o = x as Record<string, unknown>;
      for (const k of s.required ?? []) if (!(k in o)) err(`нет обязательного поля «${k}»`);
      for (const [k, v] of Object.entries(o)) {
        if (k === '__proto__' || k === 'constructor' || k === 'prototype') { out.push({ path: `${path}.${k}`, message: 'недопустимое имя поля' }); continue; }
        const ps = s.properties?.[k];
        if (ps) walk(ps, v, `${path}.${k}`, out);
        else if (s.additionalProperties === false) out.push({ path: `${path}.${k}`, message: `неизвестное поле «${k}»${s.properties ? `. Допустимо: ${Object.keys(s.properties).join(', ')}` : ''}` });
        else if (s.additionalProperties && typeof s.additionalProperties === 'object') walk(s.additionalProperties, v, `${path}.${k}`, out);
      }
    }
  };
  walk(root, value, '$', issues);
  return issues;
}
