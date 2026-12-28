// Версия 3.0: «Съел другое» с фактическими КБЖУ и таблица «план и факт» по дням.
import { useMemo, useState } from 'react';
import { useApp } from '../state/store';
import * as A3 from '../state/actions3';
import type { MealSlot, TaskStatusRec } from '../state/types';
import { MEAL_LABELS } from '../state/types';
import { LIB } from '../domain/weekly';
import { libNutrition } from '../domain/recipeLib';
import { actualNutrition, dayPlanFact, nutritionTargetsOf } from '../domain/nutrition3';
import { addDays, fmtShort, type ISODate } from '../lib/dates';
import { parseNum } from '../lib/util';
import { Note, Sheet, toast } from '../ui/kit';

export function ActualMealNote({ actual, onEdit }: { actual: NonNullable<TaskStatusRec['actual']>; onEdit: () => void }) {
  const n = actualNutrition(actual);
  return (
    <Note kind="plain">
      Фактически съедено: <b>{actual.title}</b>{actual.portions && actual.portions !== 1 ? ` × ${actual.portions}` : ''}{n ? ` — ≈${Math.round(n.kcal)} ккал, Б ${Math.round(n.p)} / Ж ${Math.round(n.f)} / У ${Math.round(n.c)}` : ' (КБЖУ не указаны)'}.{' '}
      <button className="btn ghost small" style={{ padding: 0, minHeight: 0 }} onClick={onEdit}>Изменить</button>
    </Note>
  );
}

export function ActualMealSheet({ open, taskId, date, slot, onClose }: { open: boolean; taskId: string; date: ISODate; slot: MealSlot; onClose: () => void }) {
  const data = useApp();
  const cur = data.taskStatus[taskId]?.actual ?? null;
  const [title, setTitle] = useState(cur?.title ?? '');
  const [rid, setRid] = useState(cur?.recipeId ?? '');
  const [portions, setPortions] = useState(String(cur?.portions ?? 1));
  const [k, setK] = useState({ kcal: cur?.kcal != null ? String(cur.kcal) : '', p: cur?.p != null ? String(cur.p) : '', f: cur?.f != null ? String(cur.f) : '', c: cur?.c != null ? String(cur.c) : '' });
  const [q, setQ] = useState('');
  const recipes = useMemo(() => Object.values(LIB).filter((r) => !q.trim() || r.title.toLowerCase().includes(q.trim().toLowerCase())).sort((a, b) => a.title.localeCompare(b.title, 'ru')).slice(0, 40), [q, data.customRecipes]);
  if (!open) return null;
  const pr = rid && LIB[rid] ? libNutrition(LIB[rid]) : null;
  const save = () => {
    const t = title.trim() || (rid && LIB[rid] ? LIB[rid].title : '');
    if (!t) return toast('Напишите, что съели');
    const num = (x: string) => { const v = parseNum(x); return v != null && v >= 0 && v < 10000 ? Math.round(v) : null; };
    const pv = parseNum(portions);
    const manual = num(k.kcal);
    A3.setMealActual(taskId, date, { title: t, recipeId: rid || null, portions: pv && pv > 0 ? pv : 1, kcal: manual, p: manual != null ? num(k.p) : null, f: manual != null ? num(k.f) : null, c: manual != null ? num(k.c) : null });
    toast('Записано: съедено другое');
    onClose();
  };
  return (
    <Sheet open onClose={onClose} title={`${MEAL_LABELS[slot]}: съел другое`} wide>
      <p className="muted small" style={{ marginTop: 0 }}>Приём засчитывается как состоявшийся, в факт КБЖУ дня идут значения съеденного. План и закупки не меняются. Всё, кроме названия, необязательно.</p>
      <label className="field"><span className="field-label">Что съели</span><input className="input" value={title} onChange={(e) => setTitle(e.target.value)} placeholder="например, суп в кафе у работы" /></label>
      <div className="field">
        <span className="field-label">Блюдо из библиотеки (КБЖУ посчитаются сами)</span>
        <input className="input" placeholder="Поиск рецепта" value={q} onChange={(e) => setQ(e.target.value)} />
        <select className="input" style={{ marginTop: 6 }} value={rid} onChange={(e) => setRid(e.target.value)} aria-label="Рецепт">
          <option value="">— не из библиотеки —</option>
          {rid && LIB[rid] && !recipes.some((r) => r.id === rid) && <option value={rid}>{LIB[rid].title}</option>}
          {recipes.map((r) => <option key={r.id} value={r.id}>{r.title}</option>)}
        </select>
        {rid && <label className="row nowrap" style={{ gap: 6, marginTop: 6 }}><span className="small">Порций</span><input className="input" style={{ width: 70 }} inputMode="decimal" value={portions} onChange={(e) => setPortions(e.target.value)} /></label>}
        {pr && <p className="hint">На порцию: ≈{Math.round(pr.kcal)} ккал, Б {Math.round(pr.p)} / Ж {Math.round(pr.f)} / У {Math.round(pr.c)}.</p>}
      </div>
      <div className="field">
        <span className="field-label">Или КБЖУ вручную (если знаете)</span>
        <div className="row" style={{ gap: 6, flexWrap: 'wrap' }}>
          {(['kcal', 'p', 'f', 'c'] as const).map((x) => (
            <label key={x} className="row nowrap" style={{ gap: 4 }}><span className="small muted">{x === 'kcal' ? 'ккал' : x === 'p' ? 'Б' : x === 'f' ? 'Ж' : 'У'}</span>
              <input className="input" style={{ width: 70 }} inputMode="decimal" aria-label={x === 'kcal' ? 'Ккал' : x === 'p' ? 'Белки, г' : x === 'f' ? 'Жиры, г' : 'Углеводы, г'} value={k[x]} onChange={(e) => setK({ ...k, [x]: e.target.value })} /></label>
          ))}
        </div>
      </div>
      <div className="btn-row">
        <button className="btn primary" onClick={save}>Сохранить</button>
        {cur && <button className="btn" onClick={() => { A3.setMealActual(taskId, date, null); toast('Замена убрана'); onClose(); }}>Убрать замену</button>}
        <button className="btn" onClick={onClose}>Отмена</button>
      </div>
    </Sheet>
  );
}

/** План и факт КБЖУ за последние дни. Неотмеченный приём — не нарушение: в факт не идёт и отмечается отдельно. */
export function PlanFactCard({ today, days = 14 }: { today: ISODate; days?: number }) {
  const data = useApp();
  const t = nutritionTargetsOf(data);
  const rows = useMemo(() => Array.from({ length: days }, (_, i) => dayPlanFact(data, addDays(today, -i))).filter((r) => r.plan || r.relax || r.trip), [data, today, days]);
  return (
    <div className="card">
      <h2>КБЖУ: план и факт</h2>
      <p className="muted small mt0">Цель: ≈{t.kcal} ккал, белок {t.proteinG} г{t.fatG ? `, жиры ${t.fatG} г` : ''}{t.carbsG ? `, углеводы ${t.carbsG} г` : ''}{t.fiberG ? `, клетчатка ${t.fiberG} г` : ''}. Факт — по отмеченным приёмам; «съел другое» — по введённым значениям.</p>
      <div className="table-wrap">
        <table className="table">
          <thead><tr><th>День</th><th className="n">План, ккал / Б</th><th className="n">Факт, ккал / Б</th><th>Отметки</th></tr></thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.date}>
                <td>{fmtShort(r.date)}</td>
                {r.relax || r.trip ? <td colSpan={3} className="small muted">{r.trip ? 'командировка — ориентиры без подсчёта' : 'релакс-день — без подсчёта'}</td> : (
                  <>
                    <td className="n">{r.plan ? `${r.plan.kcal} / ${r.plan.p}` : '—'}</td>
                    <td className="n">{r.marked.length ? `${r.fact.kcal} / ${r.fact.p}` : '—'}</td>
                    <td className="small">{r.unmarked.length ? `без отметки: ${r.unmarked.length}` : 'все отмечены'}{r.replaced.length ? `; другое: ${r.replaced.map((x) => x.title).join(', ')}${r.replaced.some((x) => !x.known) ? ' (КБЖУ неизвестны)' : ''}` : ''}{r.skipped.length ? `; пропущено: ${r.skipped.length}` : ''}</td>
                  </>
                )}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="hint">Неотмеченный приём — не нарушение плана: он просто не попадает в факт.</p>
    </div>
  );
}
