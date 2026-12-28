// Версия 3.0: справочник упражнений, редактор шаблонов, программы на период, тренировка на дату, болезнь, адаптация.
// Изменения шаблонов и программ касаются только будущих дат: проведённые тренировки хранят копию шаблона.
import { useMemo, useState } from 'react';
import { useApp } from '../state/store';
import * as A3 from '../state/actions3';
import { useToday } from '../lib/clock';
import { go, href } from '../app/router';
import { addDays, fmtDayMonth, fmtShort, weekdayShort, type ISODate } from '../lib/dates';
import { uid } from '../lib/util';
import type { ExerciseCategory, ExerciseDef, MeasureType, MuscleGroup, TemplateItem, TrainingProgram, WorkoutTemplate } from '../state/types';
import { EQUIPMENT_LABELS, EXERCISE_CATEGORY_LABELS, MUSCLE_GROUPS, MUSCLE_LABELS } from '../state/types';
import {
  activeExerciseDefs, allExerciseDefs, equipmentOf, exerciseDef, isBuiltinExercise, LEVEL_LABELS, MEASURE_LABELS, missingEquipment, muscleText,
} from '../domain/exercises';
import { adaptationOn, breakBefore, programList, programOn, sickList, sickOn, templateIdsOf, templateName } from '../domain/programs';
import { progressionOf, recoveryOf } from '../domain/settings3';
import { exerciseName, itemSummary, templateVersionFor } from '../domain/templates';
import { scheduledTraining } from '../domain/tasks';
import { Note, PageHead, Sheet, toast } from '../ui/kit';

const WD = ['пн', 'вт', 'ср', 'чт', 'пт', 'сб', 'вс'];
const TYPE_LABELS: Record<WorkoutTemplate['type'], string> = { strength: 'Силовая', cardio: 'Кардио', recovery: 'Восстановление', mobility: 'Подвижность', custom: 'Своя' };
const lines = (s: string) => s.split('\n').map((x) => x.trim()).filter(Boolean);
const restText = (r: number | [number, number] | null | undefined) => (r == null ? '' : Array.isArray(r) ? `${r[0]}–${r[1]} с` : `${r} с`);
function parseRange(s: string): number | [number, number] | null {
  const m = s.replace(/\s/g, '').match(/^(\d{1,3})(?:[-–](\d{1,3}))?$/);
  if (!m) return null;
  const a = +m[1], b = m[2] ? +m[2] : null;
  return b != null && b !== a ? [Math.min(a, b), Math.max(a, b)] : a;
}

// ------------------------------------------------------------------ подробное описание упражнения

export function ExerciseDefDetails({ def }: { def: ExerciseDef }) {
  const app = useApp();
  const miss = missingEquipment(def, equipmentOf(app));
  return (
    <div className="stack" style={{ gap: 10 }}>
      <div className="chips">
        <span className="chip iron">{EXERCISE_CATEGORY_LABELS[def.category]}</span>
        <span className="chip">Уровень: {LEVEL_LABELS[def.level]}</span>
        <span className="chip">Учёт: {def.measure.map((m) => MEASURE_LABELS[m]).join(', ')}</span>
        {def.restSec ? <span className="chip">Отдых {restText(def.restSec)}</span> : null}
        {def.perSide && <span className="chip">На каждую {def.perSide}</span>}
        {def.status === 'archived' && <span className="chip warn">в архиве</span>}
      </div>
      {miss.length > 0 && <Note kind="warn">Нужен инвентарь, которого нет в настройках: {miss.map((m) => EQUIPMENT_LABELS[m] ?? m).join(', ')}.</Note>}
      {def.primary.length > 0 && <p className="small mt0" style={{ margin: 0 }}><b>Основные мышцы:</b> {muscleText(def.primary)}</p>}
      {def.secondary.length > 0 && <p className="small" style={{ margin: 0 }}><b>Вспомогательные:</b> {muscleText(def.secondary)}</p>}
      {def.start && <div><h4>Исходное положение</h4><p className="small mt0" style={{ marginBottom: 0 }}>{def.start}</p></div>}
      {def.breathing && <div><h4>Дыхание</h4><p className="small mt0" style={{ marginBottom: 0 }}>{def.breathing}</p></div>}
      {def.harder && <div><h4>Усложнённый вариант</h4><p className="small mt0" style={{ marginBottom: 0 }}>{def.harder}{def.harderId ? <> — <a href={href(`/exercise/${def.harderId}`)}>{exerciseName(def.harderId)}</a></> : null}</p></div>}
      {(def.alternatives ?? []).length > 0 && (
        <div><h4>Безопасные альтернативы</h4><div className="chips">{def.alternatives!.map((a) => <a key={a} className="chip iron" href={href(`/exercise/${a}`)}>{exerciseName(a)}</a>)}</div></div>
      )}
    </div>
  );
}

// ------------------------------------------------------------------ справочник

export function ExercisesScreen() {
  const app = useApp();
  const [cat, setCat] = useState<ExerciseCategory | 'all'>('all');
  const [muscle, setMuscle] = useState<MuscleGroup | ''>('');
  const [q, setQ] = useState('');
  const [arch, setArch] = useState(false);
  void app.exercises; // реестр обновляется при изменении данных
  const list = (arch ? allExerciseDefs() : activeExerciseDefs())
    .filter((d) => d.id !== 'walk' || cat === 'recovery')
    .filter((d) => cat === 'all' || d.category === cat)
    .filter((d) => !muscle || d.primary.includes(muscle) || d.secondary.includes(muscle))
    .filter((d) => !q.trim() || d.name.toLowerCase().includes(q.trim().toLowerCase()))
    .sort((a, b) => a.name.localeCompare(b.name, 'ru'));
  return (
    <div className="page">
      <PageHead title="Справочник упражнений" sub="Встроенные, свои и добавленные из файла обновления" backTo="/training"
        right={<a className="btn iron small" href={href('/exercise-edit/new')}>Добавить упражнение</a>} />
      <Note kind="plain">Новое упражнение само в программу не попадает: добавьте его в шаблон тренировки.</Note>
      <div className="card flat" style={{ margin: '12px 0', display: 'grid', gap: 10 }}>
        <input className="input" placeholder="Поиск по названию" value={q} onChange={(e) => setQ(e.target.value)} />
        <div className="chips">
          <button className={`chip${cat === 'all' ? ' iron' : ''}`} onClick={() => setCat('all')}>Все</button>
          {(Object.keys(EXERCISE_CATEGORY_LABELS) as ExerciseCategory[]).map((c) => <button key={c} className={`chip${cat === c ? ' iron' : ''}`} aria-pressed={cat === c} onClick={() => setCat(c)}>{EXERCISE_CATEGORY_LABELS[c]}</button>)}
        </div>
        <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
          <select className="input" style={{ width: 'auto' }} aria-label="Мышцы" value={muscle} onChange={(e) => setMuscle(e.target.value as MuscleGroup | '')}>
            <option value="">Все мышцы</option>
            {MUSCLE_GROUPS.map((m) => <option key={m} value={m}>{MUSCLE_LABELS[m]}</option>)}
          </select>
          <label className="row nowrap small" style={{ gap: 6 }}><input type="checkbox" checked={arch} onChange={(e) => setArch(e.target.checked)} /> Показать архивные</label>
        </div>
      </div>
      <div className="card">
        {list.length === 0 ? <p className="muted mt0">Ничего не найдено.</p> : (
          <div className="list">
            {list.map((d) => (
              <a key={d.id} className="li" href={href(`/exercise/${d.id}`)}>
                <span className="grow">
                  <b>{d.name}</b>{d.status === 'archived' && <span className="chip warn" style={{ marginLeft: 6 }}>архив</span>}{!isBuiltinExercise(d.id) && <span className="chip" style={{ marginLeft: 6 }}>{d.source === 'import' ? 'из файла' : 'своё'}</span>}
                  <span className="small muted" style={{ display: 'block' }}>{EXERCISE_CATEGORY_LABELS[d.category]} · {muscleText(d.primary) || '—'} · {LEVEL_LABELS[d.level]}</span>
                </span>
              </a>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

const EMPTY_DEF: ExerciseDef = {
  id: '', name: '', category: 'strength', primary: [], secondary: [], equipment: ['bodyweight'], start: '', steps: [], breathing: '', mistakes: [], precautions: [],
  easier: '', harder: '', perSide: null, measure: ['reps'], restSec: [60, 90], level: 1, status: 'active', source: 'user',
};

export function ExerciseEditScreen({ id }: { id: string }) {
  const app = useApp();
  const isNew = id === 'new';
  const base = isNew ? EMPTY_DEF : exerciseDef(id);
  const [d, setD] = useState<ExerciseDef | null>(base ? { ...base } : null);
  const [steps, setSteps] = useState((base?.steps ?? []).join('\n'));
  const [mist, setMist] = useState((base?.mistakes ?? []).join('\n'));
  const [prec, setPrec] = useState((base?.precautions ?? []).join('\n'));
  const [rest, setRest] = useState(base ? restText(base.restSec).replace(' с', '') : '60–90');
  const [err, setErr] = useState<string | null>(null);
  if (!d) return <div className="page"><PageHead title="Упражнение не найдено" backTo="/exercises" /></div>;
  const set = <K extends keyof ExerciseDef>(k: K, v: ExerciseDef[K]) => setD({ ...d, [k]: v });
  const toggle = <T,>(arr: T[], v: T) => (arr.includes(v) ? arr.filter((x) => x !== v) : [...arr, v]);
  const eqItems = Array.from(new Set([...Object.keys(EQUIPMENT_LABELS), ...equipmentOf(app).items]));
  const save = () => {
    const name = d.name.trim();
    if (!name) return setErr('Укажите название.');
    if (!lines(steps).length) return setErr('Опишите хотя бы один шаг выполнения.');
    if (!d.measure.length) return setErr('Выберите, как учитывать выполнение.');
    const r = parseRange(rest);
    if (r == null) return setErr('Отдых — число секунд или диапазон, например 60–90.');
    const out: ExerciseDef = { ...d, id: isNew ? uid('ex') : d.id, name, steps: lines(steps), mistakes: lines(mist), precautions: lines(prec), restSec: r };
    A3.saveExercise(out);
    toast(isNew ? 'Упражнение добавлено в справочник' : 'Изменения сохранены');
    go(`/exercise/${out.id}`, undefined, true);
  };
  return (
    <div className="page narrow">
      <PageHead title={isNew ? 'Новое упражнение' : `Изменить: ${base!.name}`} backTo={isNew ? '/exercises' : `/exercise/${id}`} />
      {!isNew && isBuiltinExercise(id) && <Note kind="plain">Это встроенное упражнение. Ваши правки сохраняются отдельно; прошлые тренировки не меняются.</Note>}
      <div className="card stack" style={{ gap: 12 }}>
        <label className="field"><span className="field-label">Название</span><input className="input" value={d.name} onChange={(e) => set('name', e.target.value)} /></label>
        <label className="field"><span className="field-label">Категория</span>
          <select className="input" value={d.category} onChange={(e) => set('category', e.target.value as ExerciseCategory)}>
            {(Object.keys(EXERCISE_CATEGORY_LABELS) as ExerciseCategory[]).map((c) => <option key={c} value={c}>{EXERCISE_CATEGORY_LABELS[c]}</option>)}
          </select>
        </label>
        <div className="field"><span className="field-label">Основные мышцы</span>
          <div className="chips">{MUSCLE_GROUPS.map((m) => <button key={m} className={`chip${d.primary.includes(m) ? ' iron' : ''}`} aria-pressed={d.primary.includes(m)} onClick={() => setD({ ...d, primary: toggle(d.primary, m), secondary: d.secondary.filter((x) => x !== m) })}>{MUSCLE_LABELS[m]}</button>)}</div>
        </div>
        <div className="field"><span className="field-label">Вспомогательные мышцы</span>
          <div className="chips">{MUSCLE_GROUPS.filter((m) => !d.primary.includes(m)).map((m) => <button key={m} className={`chip${d.secondary.includes(m) ? ' sea' : ''}`} aria-pressed={d.secondary.includes(m)} onClick={() => set('secondary', toggle(d.secondary, m))}>{MUSCLE_LABELS[m]}</button>)}</div>
        </div>
        <div className="field"><span className="field-label">Инвентарь</span>
          <div className="chips">{eqItems.map((x) => <button key={x} className={`chip${d.equipment.includes(x) ? ' iron' : ''}`} aria-pressed={d.equipment.includes(x)} onClick={() => set('equipment', toggle(d.equipment, x))}>{EQUIPMENT_LABELS[x] ?? x}</button>)}</div>
        </div>
        <div className="field"><span className="field-label">Как учитывать</span>
          <div className="chips">{(Object.keys(MEASURE_LABELS) as MeasureType[]).map((m) => <button key={m} className={`chip${d.measure.includes(m) ? ' iron' : ''}`} aria-pressed={d.measure.includes(m)} onClick={() => set('measure', toggle(d.measure, m))}>{MEASURE_LABELS[m]}</button>)}</div>
        </div>
        <div className="row" style={{ gap: 12, flexWrap: 'wrap' }}>
          <label className="field" style={{ margin: 0 }}><span className="field-label">Поочерёдно на каждую</span>
            <select className="input" value={d.perSide ?? ''} onChange={(e) => set('perSide', e.target.value || null)}>
              <option value="">нет (двусторонне)</option><option value="руку">руку</option><option value="ногу">ногу</option><option value="сторону">сторону</option>
            </select>
          </label>
          <label className="field" style={{ margin: 0 }}><span className="field-label">Отдых, сек</span><input className="input" style={{ width: 110 }} value={rest} onChange={(e) => setRest(e.target.value)} placeholder="60–90" /></label>
          <div className="field" style={{ margin: 0 }}><span className="field-label">Уровень</span>
            <div className="seg">{([1, 2, 3] as const).map((l) => <button key={l} type="button" aria-pressed={d.level === l} onClick={() => set('level', l)}>{LEVEL_LABELS[l]}</button>)}</div>
          </div>
        </div>
        <label className="field"><span className="field-label">Исходное положение</span><textarea className="input" value={d.start} onChange={(e) => set('start', e.target.value)} /></label>
        <label className="field"><span className="field-label">Как выполнять — по шагу на строке</span><textarea className="input" value={steps} onChange={(e) => setSteps(e.target.value)} /></label>
        <label className="field"><span className="field-label">Дыхание</span><input className="input" value={d.breathing} onChange={(e) => set('breathing', e.target.value)} /></label>
        <label className="field"><span className="field-label">Типичные ошибки — по одной на строке</span><textarea className="input" value={mist} onChange={(e) => setMist(e.target.value)} /></label>
        <label className="field"><span className="field-label">Меры предосторожности — по одной на строке</span><textarea className="input" value={prec} onChange={(e) => setPrec(e.target.value)} /></label>
        <label className="field"><span className="field-label">Облегчённый вариант</span><input className="input" value={d.easier} onChange={(e) => set('easier', e.target.value)} /></label>
        <label className="field"><span className="field-label">Усложнённый вариант</span><input className="input" value={d.harder} onChange={(e) => set('harder', e.target.value)} /></label>
        {err && <p className="error-text">{err}</p>}
        <div className="btn-row">
          <button className="btn iron" onClick={save}>Сохранить</button>
          {!isNew && <button className="btn" onClick={() => { A3.setExerciseArchived(base!, base!.status !== 'archived'); toast(base!.status === 'archived' ? 'Упражнение возвращено из архива' : 'Упражнение в архиве — история сохранена'); go(`/exercise/${id}`, undefined, true); }}>{base!.status === 'archived' ? 'Вернуть из архива' : 'В архив'}</button>}
        </div>
      </div>
    </div>
  );
}

// ------------------------------------------------------------------ шаблоны

export function TemplatesScreen() {
  const app = useApp();
  const today = useToday();
  const [arch, setArch] = useState(false);
  const ids = templateIdsOf(app, { archived: arch, date: today }).filter((x) => x !== 'stepper' || !!templateVersionFor(app, x, today));
  const create = () => go(`/template/${uid('tpl')}`, { new: 1 });
  return (
    <div className="page">
      <PageHead title="Шаблоны тренировок" sub="Изменения действуют с выбранной даты; прошлые тренировки не меняются" backTo="/training"
        right={<button className="btn iron small" onClick={create}>Новый шаблон</button>} />
      <label className="row nowrap small" style={{ gap: 6, margin: '8px 0' }}><input type="checkbox" checked={arch} onChange={(e) => setArch(e.target.checked)} /> Показать архивные</label>
      <div className="stack" style={{ gap: 12 }}>
        {ids.map((id) => {
          const t = templateVersionFor(app, id, today)?.template ?? templateVersionFor(app, id, '9999-12-31')?.template;
          if (!t) return null;
          const future = Object.values(app.templateVersions).filter((v) => v.templateId === id && v.effectiveFrom > today).sort((a, b) => a.effectiveFrom.localeCompare(b.effectiveFrom))[0];
          return (
            <a key={id} className="card" style={{ color: 'inherit', textDecoration: 'none' }} href={href(`/template/${id}`)}>
              <div className="card-head"><h2>{t.name}</h2><span className="chip iron">{TYPE_LABELS[t.type]}</span></div>
              {t.archived && <span className="chip warn">архив</span>}
              {future && <p className="small" style={{ margin: '0 0 6px' }}>С {fmtDayMonth(future.effectiveFrom)} — новая версия{future.template.name !== t.name ? ` «${future.template.name}»` : ''}.</p>}
              <p className="small muted mt0" style={{ marginBottom: 0 }}>{t.items.map((i) => exerciseName(i.exerciseId)).join(' · ') || 'Упражнений пока нет'}</p>
            </a>
          );
        })}
      </div>
    </div>
  );
}

function ItemEditor({ it, onChange, onRemove, onUp, onDown, bells }: { it: TemplateItem; onChange: (x: TemplateItem) => void; onRemove: () => void; onUp?: () => void; onDown?: () => void; bells: number[] }) {
  const def = exerciseDef(it.exerciseId);
  const num = (v: string) => { const n = parseFloat(v.replace(',', '.')); return Number.isFinite(n) && n >= 0 ? n : null; };
  const mode: 'reps' | 'seconds' | 'minutes' = it.minutes != null ? 'minutes' : it.seconds != null ? 'seconds' : 'reps';
  return (
    <div className="setdet-row">
      <div className="row between" style={{ gap: 6 }}>
        <b className="grow">{exerciseName(it.exerciseId)}</b>
        {onUp && <button className="btn small" aria-label="Выше" onClick={onUp}>↑</button>}
        {onDown && <button className="btn small" aria-label="Ниже" onClick={onDown}>↓</button>}
        <button className="btn small" onClick={onRemove}>Убрать</button>
      </div>
      <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
        <label className="row nowrap" style={{ gap: 4 }}><span className="small muted">Подходов</span><input className="input" style={{ width: 56 }} inputMode="numeric" value={it.sets} onChange={(e) => onChange({ ...it, sets: Math.max(1, Math.min(10, parseInt(e.target.value, 10) || 1)) })} /></label>
        <select className="input" style={{ width: 'auto' }} aria-label="Учёт" value={mode} onChange={(e) => {
          const m = e.target.value;
          onChange({ ...it, reps: m === 'reps' ? it.reps ?? 8 : null, seconds: m === 'seconds' ? it.seconds ?? 20 : null, minutes: m === 'minutes' ? it.minutes ?? 10 : null });
        }}>
          <option value="reps">повторы</option><option value="seconds">секунды</option><option value="minutes">минуты</option>
        </select>
        <input className="input" style={{ width: 70 }} inputMode="numeric" aria-label="Сколько" value={(mode === 'reps' ? it.reps : mode === 'seconds' ? it.seconds : Array.isArray(it.minutes) ? it.minutes[1] : it.minutes) ?? ''}
          onChange={(e) => { const n = num(e.target.value); onChange({ ...it, [mode]: n == null ? null : Math.round(n) } as TemplateItem); }} />
        {(def?.equipment.includes('kettlebell') || it.kettlebellKg != null) && (
          <select className="input" style={{ width: 'auto' }} aria-label="Гиря" value={it.kettlebellKg ?? ''} onChange={(e) => { const kg = e.target.value ? +e.target.value : null; onChange({ ...it, kettlebellKg: kg, weightKg: kg ? [kg, kg] : null }); }}>
            <option value="">без гири</option>{bells.map((kg) => <option key={kg} value={kg}>{kg} кг</option>)}
          </select>
        )}
      </div>
      <details>
        <summary className="small">Темп, паузы, RIR, отдых, облегчённый вариант</summary>
        <div className="row" style={{ gap: 8, flexWrap: 'wrap', marginTop: 8 }}>
          <label className="row nowrap" style={{ gap: 4 }}><span className="small muted">Темп</span><input className="input" style={{ width: 90 }} placeholder="3-1-1-0" value={it.tempo ?? ''} onChange={(e) => onChange({ ...it, tempo: /^\d-\d-\d-\d$/.test(e.target.value) ? e.target.value : e.target.value ? e.target.value.slice(0, 7) : null })} /></label>
          <label className="row nowrap" style={{ gap: 4 }}><span className="small muted">Пауза вверху, с</span><input className="input" style={{ width: 52 }} inputMode="numeric" value={it.pauseTopSec ?? ''} onChange={(e) => onChange({ ...it, pauseTopSec: num(e.target.value) })} /></label>
          <label className="row nowrap" style={{ gap: 4 }}><span className="small muted">внизу, с</span><input className="input" style={{ width: 52 }} inputMode="numeric" value={it.pauseBottomSec ?? ''} onChange={(e) => onChange({ ...it, pauseBottomSec: num(e.target.value) })} /></label>
          <label className="row nowrap" style={{ gap: 4 }}><span className="small muted">RIR</span><input className="input" style={{ width: 52 }} inputMode="numeric" value={typeof it.rir === 'number' ? it.rir : Array.isArray(it.rir) ? `${it.rir[0]}-${it.rir[1]}` : ''} onChange={(e) => onChange({ ...it, rir: parseRange(e.target.value) })} /></label>
          <label className="row nowrap" style={{ gap: 4 }}><span className="small muted">Отдых, с</span><input className="input" style={{ width: 80 }} value={restText(it.restSec).replace(' с', '')} onChange={(e) => onChange({ ...it, restSec: parseRange(e.target.value) })} /></label>
        </div>
        <label className="field" style={{ marginTop: 8 }}><span className="field-label">Облегчённый вариант (текст)</span><input className="input" value={it.easier?.note ?? ''} onChange={(e) => onChange({ ...it, easier: e.target.value ? { ...(it.easier ?? {}), note: e.target.value } : null })} /></label>
        <label className="field"><span className="field-label">Заметка</span><input className="input" value={it.note ?? ''} onChange={(e) => onChange({ ...it, note: e.target.value || null })} /></label>
      </details>
    </div>
  );
}

export function TemplateEditScreen({ id, isNew }: { id: string; isNew: boolean }) {
  const app = useApp();
  const today = useToday();
  const cur = templateVersionFor(app, id, '9999-12-31')?.template ?? null;
  const [t, setT] = useState<WorkoutTemplate>(() => cur ? JSON.parse(JSON.stringify(cur)) : { id, name: 'Новая тренировка', type: 'strength', durationMin: [30, 45], restSec: [60, 90], description: '', items: [] });
  const [from, setFrom] = useState<ISODate>(addDays(today, 1));
  const [pick, setPick] = useState(false);
  const [q, setQ] = useState('');
  const bells = equipmentOf(app).kettlebellsKg;
  const history = Object.values(app.templateVersions).filter((v) => v.templateId === id).sort((a, b) => b.effectiveFrom.localeCompare(a.effectiveFrom));
  if (!cur && !isNew) return <div className="page"><PageHead title="Шаблон не найден" backTo="/templates" /></div>;
  const setItem = (i: number, x: TemplateItem) => setT({ ...t, items: t.items.map((y, j) => (j === i ? x : y)) });
  const move = (i: number, dir: -1 | 1) => { const items = t.items.slice(); [items[i], items[i + dir]] = [items[i + dir], items[i]]; setT({ ...t, items }); };
  const add = (exId: string) => {
    const def = exerciseDef(exId);
    const it: TemplateItem = def?.measure.includes('minutes') ? { exerciseId: exId, sets: 1, minutes: 10 } : def?.measure.includes('seconds') && !def.measure.includes('reps') ? { exerciseId: exId, sets: 2, seconds: 20 } : { exerciseId: exId, sets: 2, reps: 8 };
    if (def?.perSide) it.perSide = def.perSide;
    if (def?.equipment.includes('kettlebell')) { it.kettlebellKg = bells[0] ?? null; it.weightKg = bells[0] ? [bells[0], bells[0]] : null; }
    setT({ ...t, items: [...t.items, it] });
    setPick(false);
  };
  const save = () => {
    if (!t.name.trim()) return toast('Укажите название');
    if (from < today) return toast('Дата начала — не раньше сегодняшней: прошлое не меняется');
    A3.saveTemplate({ ...t, name: t.name.trim() }, from, isNew ? 'Создан вручную' : 'Изменён вручную');
    toast(`Сохранено: действует с ${fmtDayMonth(from)}`);
    go('/templates', undefined, true);
  };
  const candidates = activeExerciseDefs().filter((d) => d.id !== 'walk' && (!q.trim() || d.name.toLowerCase().includes(q.trim().toLowerCase()))).sort((a, b) => a.name.localeCompare(b.name, 'ru'));
  return (
    <div className="page narrow">
      <PageHead title={isNew ? 'Новый шаблон' : t.name} sub={isNew ? 'Шаблон сам не назначается: добавьте его в программу или на дату' : 'Новая версия действует с выбранной даты'} backTo="/templates" />
      <div className="card stack" style={{ gap: 12 }}>
        <label className="field"><span className="field-label">Название</span><input className="input" value={t.name} onChange={(e) => setT({ ...t, name: e.target.value })} /></label>
        <div className="row" style={{ gap: 12, flexWrap: 'wrap' }}>
          <label className="field" style={{ margin: 0 }}><span className="field-label">Тип</span>
            <select className="input" value={t.type} onChange={(e) => setT({ ...t, type: e.target.value as WorkoutTemplate['type'] })}>
              {(Object.keys(TYPE_LABELS) as WorkoutTemplate['type'][]).map((k) => <option key={k} value={k}>{TYPE_LABELS[k]}</option>)}
            </select>
          </label>
          <label className="field" style={{ margin: 0 }}><span className="field-label">Отдых между подходами, с</span><input className="input" style={{ width: 100 }} defaultValue={restText(t.restSec).replace(' с', '')} onBlur={(e) => { const r = parseRange(e.target.value); setT({ ...t, restSec: r == null ? null : Array.isArray(r) ? r : [r, r] }); }} /></label>
          <label className="field" style={{ margin: 0 }}><span className="field-label">Длительность, мин</span><input className="input" style={{ width: 100 }} defaultValue={t.durationMin ? `${t.durationMin[0]}-${t.durationMin[1]}` : ''} onBlur={(e) => { const r = parseRange(e.target.value); setT({ ...t, durationMin: r == null ? null : Array.isArray(r) ? r : [r, r] }); }} /></label>
        </div>
        <label className="field"><span className="field-label">Описание</span><textarea className="input" value={t.description} onChange={(e) => setT({ ...t, description: e.target.value })} /></label>
        <h3 style={{ margin: 0 }}>Упражнения</h3>
        {t.items.length === 0 && <p className="muted small mt0">Добавьте упражнения из справочника.</p>}
        {t.items.map((it, i) => (
          <ItemEditor key={`${i}-${it.exerciseId}`} it={it} bells={bells} onChange={(x) => setItem(i, x)} onRemove={() => setT({ ...t, items: t.items.filter((_, j) => j !== i) })}
            onUp={i > 0 ? () => move(i, -1) : undefined} onDown={i < t.items.length - 1 ? () => move(i, 1) : undefined} />
        ))}
        <button className="btn" onClick={() => setPick(true)}>Добавить упражнение</button>
        <label className="field"><span className="field-label">Действует с</span><input className="input" type="date" min={today} value={from} onChange={(e) => setFrom(e.target.value)} /></label>
        <div className="btn-row">
          <button className="btn iron" onClick={save}>Сохранить</button>
          {!isNew && <button className="btn" onClick={() => { if (confirm('Убрать шаблон в архив с выбранной даты? Прошлые тренировки сохранятся.')) { A3.saveTemplate({ ...t, archived: !t.archived }, from, t.archived ? 'Возвращён из архива' : 'В архив'); go('/templates', undefined, true); } }}>{t.archived ? 'Вернуть из архива' : 'В архив'}</button>}
        </div>
      </div>
      {history.length > 0 && (
        <div className="card">
          <h3>Версии</h3>
          <div className="list">{history.map((v) => <div className="li" key={v.id}><span className="grow small"><b>с {fmtDayMonth(v.effectiveFrom)}</b> — {v.reason ?? (v.source === 'seed' ? 'исходная' : 'обновление')}{v.patchId ? ' (из файла)' : ''}</span></div>)}</div>
        </div>
      )}
      <Sheet open={pick} onClose={() => setPick(false)} title="Добавить упражнение">
        <input className="input" placeholder="Поиск" value={q} onChange={(e) => setQ(e.target.value)} />
        <div className="list" style={{ marginTop: 8, maxHeight: '55vh', overflow: 'auto' }}>
          {candidates.map((d) => (
            <button key={d.id} className="li" style={{ textAlign: 'left', width: '100%', background: 'none', border: 0 }} onClick={() => add(d.id)}>
              <span className="grow"><b>{d.name}</b><span className="small muted" style={{ display: 'block' }}>{EXERCISE_CATEGORY_LABELS[d.category]} · {muscleText(d.primary) || '—'}</span></span>
            </button>
          ))}
        </div>
      </Sheet>
    </div>
  );
}

// ------------------------------------------------------------------ программы

export function ProgramsScreen() {
  const app = useApp();
  const today = useToday();
  const [edit, setEdit] = useState<TrainingProgram | null>(null);
  const [arch, setArch] = useState(false);
  const list = programList(app, { archived: arch });
  const active = programOn(app, today);
  const blank = (): TrainingProgram => ({ id: uid('prog'), name: 'Новая программа', from: addDays(today, 1), to: addDays(today, 28), schedule: [], rotation: [], status: 'active', source: 'user', createdAt: '', updatedAt: '' });
  return (
    <div className="page narrow">
      <PageHead title="Программы на период" sub="Какие тренировки в какие дни недели — с даты по дату" backTo="/training"
        right={<button className="btn iron small" onClick={() => setEdit(blank())}>Новая программа</button>} />
      <Note kind="plain">Без программы действует обычное расписание. Командировки, болезнь и релакс-дни важнее программы; тренировка, назначенная на конкретную дату, важнее всего.</Note>
      <label className="row nowrap small" style={{ gap: 6, margin: '8px 0' }}><input type="checkbox" checked={arch} onChange={(e) => setArch(e.target.checked)} /> Показать архивные</label>
      <div className="stack" style={{ gap: 12 }}>
        {list.length === 0 && <p className="muted">Программ пока нет.</p>}
        {list.map((p) => (
          <div className="card" key={p.id}>
            <div className="card-head"><h2>{p.name}</h2>{active?.id === p.id ? <span className="chip iron">действует</span> : p.status === 'archived' ? <span className="chip warn">архив</span> : p.from > today ? <span className="chip">с {fmtDayMonth(p.from)}</span> : null}</div>
            <p className="small mt0">{fmtDayMonth(p.from)} — {p.to ? fmtDayMonth(p.to) : 'без даты окончания'}{p.source === 'import' ? ' · из файла обновления' : ''}</p>
            <p className="small muted" style={{ margin: 0 }}>{p.schedule.slice().sort((a, b) => a.weekday - b.weekday).map((s) => `${WD[s.weekday - 1]} — ${s.templateId === 'rotation' ? `по очереди (${p.rotation.map((r) => templateName(app, r)).join(', ')})` : templateName(app, s.templateId)}${s.time ? ` ${s.time}` : ''}`).join('; ') || 'дни не выбраны'}</p>
            <div className="btn-row" style={{ marginTop: 8 }}>
              <button className="btn small" onClick={() => setEdit(p)}>Изменить</button>
              <button className="btn small" onClick={() => A3.setProgramArchived(p, p.status !== 'archived')}>{p.status === 'archived' ? 'Вернуть' : 'В архив'}</button>
            </div>
          </div>
        ))}
      </div>
      {edit && <ProgramSheet p={edit} onClose={() => setEdit(null)} />}
    </div>
  );
}

function ProgramSheet({ p, onClose }: { p: TrainingProgram; onClose: () => void }) {
  const app = useApp();
  const today = useToday();
  const [x, setX] = useState<TrainingProgram>(p);
  const tids = templateIdsOf(app, { date: x.from }).filter((t) => t !== 'recovery');
  const slot = (wd: number) => x.schedule.find((s) => s.weekday === wd);
  const setSlot = (wd: number, templateId: string, time?: string | null) => {
    const rest = x.schedule.filter((s) => s.weekday !== wd);
    setX({ ...x, schedule: templateId ? [...rest, { weekday: wd, templateId, time: time ?? slot(wd)?.time ?? null }] : rest });
  };
  const save = () => {
    if (!x.name.trim()) return toast('Укажите название');
    if (x.to && x.to < x.from) return toast('Дата окончания раньше даты начала');
    if (x.from < today && x.from !== p.from) return toast('Начало — не раньше сегодняшнего дня');
    if (x.schedule.some((s) => s.templateId === 'rotation') && !x.rotation.length) return toast('Выберите шаблоны для очереди');
    const { createdAt, updatedAt: _u, source, ...rest } = x;
    A3.saveProgram({ ...rest, name: x.name.trim(), createdAt: createdAt || undefined, source });
    toast('Программа сохранена');
    onClose();
  };
  return (
    <Sheet open onClose={onClose} title={p.createdAt ? 'Программа' : 'Новая программа'} wide>
      <div className="stack" style={{ gap: 10 }}>
        <label className="field"><span className="field-label">Название</span><input className="input" value={x.name} onChange={(e) => setX({ ...x, name: e.target.value })} /></label>
        <div className="row" style={{ gap: 12, flexWrap: 'wrap' }}>
          <label className="field" style={{ margin: 0 }}><span className="field-label">С</span><input className="input" type="date" value={x.from} onChange={(e) => setX({ ...x, from: e.target.value })} /></label>
          <label className="field" style={{ margin: 0 }}><span className="field-label">По (необязательно)</span><input className="input" type="date" value={x.to ?? ''} onChange={(e) => setX({ ...x, to: e.target.value || null })} /></label>
        </div>
        <div className="list">
          {[1, 2, 3, 4, 5, 6, 7].map((wd) => (
            <div className="li" key={wd} style={{ gap: 8 }}>
              <b style={{ width: 28 }}>{WD[wd - 1]}</b>
              <select className="input grow" value={slot(wd)?.templateId ?? ''} aria-label={`${WD[wd - 1]}: тренировка`} onChange={(e) => setSlot(wd, e.target.value)}>
                <option value="">отдых</option>
                <option value="rotation">по очереди</option>
                <option value="recovery">прогулка / восстановление</option>
                {tids.map((t) => <option key={t} value={t}>{templateName(app, t, x.from)}</option>)}
              </select>
              {slot(wd) && <input className="input" type="time" style={{ width: 110 }} aria-label="Время" value={slot(wd)?.time ?? ''} onChange={(e) => setSlot(wd, slot(wd)!.templateId, e.target.value || null)} />}
            </div>
          ))}
        </div>
        {x.schedule.some((s) => s.templateId === 'rotation') && (
          <div className="field"><span className="field-label">Очередь (в дни «по очереди»): {x.rotation.map((r) => templateName(app, r)).join(' → ') || 'не выбрана'}</span>
            <div className="chips">
              {tids.map((t) => <button key={t} className="chip iron" onClick={() => setX({ ...x, rotation: [...x.rotation, t] })}>+ {templateName(app, t, x.from)}</button>)}
              {x.rotation.length > 0 && <button className="chip" onClick={() => setX({ ...x, rotation: x.rotation.slice(0, -1) })}>Убрать последний</button>}
            </div>
            <p className="hint">Очередь идёт только по проведённым дням: командировка или болезнь её не сдвигают и не удваивают нагрузку.</p>
          </div>
        )}
        <label className="field"><span className="field-label">Заметка</span><input className="input" value={x.note ?? ''} onChange={(e) => setX({ ...x, note: e.target.value || null })} /></label>
        <div className="btn-row"><button className="btn iron" onClick={save}>Сохранить</button><button className="btn" onClick={onClose}>Отмена</button></div>
      </div>
    </Sheet>
  );
}

// ------------------------------------------------------------------ тренировка на дату

export function DayTrainingSheet({ date, onClose }: { date: ISODate | null; onClose: () => void }) {
  const app = useApp();
  if (!date) return null;
  const tids = templateIdsOf(app, { date });
  const cur = app.trainingPlan?.[date];
  const sched = scheduledTraining(app, date);
  const pick = (tid: string | null) => { A3.setTrainingOnDate(date, tid); toast(tid ? 'Тренировка на дату назначена' : 'Вернули по программе'); onClose(); };
  return (
    <Sheet open onClose={onClose} title={`Тренировка: ${weekdayShort(date)}, ${fmtShort(date)}`}>
      <p className="muted" style={{ marginTop: 0 }}>Сейчас: {sched ? (sched.templateId === 'rest' ? 'отдых' : sched.label) : 'отдых'}{sched?.reason === 'trip' ? ' (командировка)' : sched?.reason === 'sick' ? ' (болезнь)' : ''}.</p>
      {sched?.reason === 'sick' && <Note kind="plain">Во время болезни тренировки на паузе. Завершите болезнь, чтобы вернуться к плану.</Note>}
      <div className="list">
        {tids.map((t) => <button key={t} className="li" style={{ width: '100%', textAlign: 'left', background: 'none', border: 0 }} onClick={() => pick(t)}><span className="grow"><b>{templateName(app, t, date)}</b></span>{cur?.templateId === t && <span className="chip iron">выбрано</span>}</button>)}
        <button className="li" style={{ width: '100%', textAlign: 'left', background: 'none', border: 0 }} onClick={() => pick('rest')}><span className="grow"><b>Отдых</b></span>{cur?.templateId === 'rest' && <span className="chip iron">выбрано</span>}</button>
      </div>
      {cur && <button className="btn" style={{ marginTop: 10 }} onClick={() => pick(null)}>Вернуть по программе / расписанию</button>}
    </Sheet>
  );
}

// ------------------------------------------------------------------ болезнь и адаптация (карточки для раздела «Тренировки»)

export function TrainingStateCards() {
  const app = useApp();
  const today = useToday();
  const sick = sickOn(app, today);
  const adapt = adaptationOn(app, today);
  const br = useMemo(() => breakBefore(app, today), [app.trainingLogs, app.trips, app.sickPeriods, today]);
  const rec = recoveryOf(app.settings);
  const past = sickList(app).filter((s) => s.to && s.to < today).slice(-3).reverse();
  const [note, setNote] = useState('');
  return (
    <div className="card">
      <h3>Самочувствие и перерывы</h3>
      {sick ? (
        <>
          <Note kind="info">Болезнь с {fmtDayMonth(sick.from)}: тренировки на паузе, пропуски не считаются. Нагрузку не компенсируем.</Note>
          <div className="btn-row" style={{ marginTop: 8 }}>
            <button className="btn iron" onClick={() => { A3.endSick(sick.id, addDays(today, -1)); if (confirm(`Включить адаптационную неделю (${rec.adaptationDays} дн.) — меньше подходов и гиря легче?`)) A3.enableAdaptation(today, 'после болезни'); }}>Я выздоровел(а)</button>
          </div>
        </>
      ) : (
        <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
          <input className="input grow" placeholder="Заметка (необязательно)" value={note} onChange={(e) => setNote(e.target.value)} />
          <button className="btn" onClick={() => { A3.startSick(today, note.trim() || null); setNote(''); toast('Тренировки на паузе'); }}>Заболел(а) — пауза</button>
        </div>
      )}
      {adapt ? (
        <Note kind="plain">Адаптационная неделя до {fmtDayMonth(adapt.to)} ({adapt.reason}). <button className="btn ghost small" onClick={() => A3.cancelAdaptation(adapt.from)}>Отменить</button></Note>
      ) : !sick && br && br.days >= progressionOf(app.settings).breakDays && (
        <Note kind="info">Перерыв {br.days} дн.{br.reason === 'trip' ? ' после командировки' : br.reason === 'sick' ? ' после болезни' : ''}. Можно начать с адаптационной недели.
          <div><button className="btn small" style={{ marginTop: 6 }} onClick={() => A3.enableAdaptation(today, br.reason === 'trip' ? 'после командировки' : br.reason === 'sick' ? 'после болезни' : 'после перерыва')}>Включить адаптационную неделю</button></div>
        </Note>
      )}
      {past.length > 0 && <p className="small muted" style={{ marginBottom: 0 }}>Прошлые паузы: {past.map((s) => `${fmtDayMonth(s.from)}–${fmtDayMonth(s.to!)}`).join(', ')}</p>}
    </div>
  );
}

export function TrainingLinks() {
  return (
    <div className="card">
      <h3>Настройка тренировок</h3>
      <div className="list">
        <a className="li" href={href('/exercises')}><span className="grow"><b>Справочник упражнений</b><span className="small muted" style={{ display: 'block' }}>Техника, мышцы, свои упражнения</span></span></a>
        <a className="li" href={href('/templates')}><span className="grow"><b>Шаблоны тренировок</b><span className="small muted" style={{ display: 'block' }}>Силовые А, Б, В, Г, кардио, восстановление, свои</span></span></a>
        <a className="li" href={href('/programs')}><span className="grow"><b>Программы на период</b><span className="small muted" style={{ display: 'block' }}>Дни недели, даты начала и окончания</span></span></a>
        <a className="li" href={href('/progress', { tab: 'muscles' })}><span className="grow"><b>Мышечный баланс</b><span className="small muted" style={{ display: 'block' }}>Нагрузка по группам мышц</span></span></a>
      </div>
    </div>
  );
}

export { itemSummary };
