// Версия 3.0: «Мышечный баланс», «Мои параметры», аналитика веса, дневник самочувствия, камера с полупрозрачным
// прошлым снимком и сравнение фото с весом и замерами на дату снимка.
import { useEffect, useMemo, useRef, useState } from 'react';
import { useApp, photoURL } from '../state/store';
import * as A from '../state/actions';
import * as A3 from '../state/actions3';
import { useToday } from '../lib/clock';
import { href } from '../app/router';
import { addDays, diffDays, fmtDayMonth, fmtFull, fmtShort, isISODate, type ISODate } from '../lib/dates';
import { fmtKg, fmtNum, fmtSigned, parseNum } from '../lib/util';
import type { MeasureKind, MuscleGroup, PainArea, PhotoMeta, PhotoPose, WellbeingRec } from '../state/types';
import { MUSCLE_LABELS, PAIN_AREA_LABELS, POSE_LABELS } from '../state/types';
import { LOAD_LABELS, muscleMonths, muscleStats, muscleWeeks, weekStart, type LoadLevel, type MuscleStat } from '../domain/muscles';
import { MEASURES, MEASURE_LABEL, WEIGH_HOW, measureSeries, measureStat, valueOn, weightAnalytics } from '../domain/body';
import { exerciseName } from '../domain/templates';
import { remindersOf } from '../domain/settings3';
import { Empty, Note, Seg, Sheet, Switch, toast } from '../ui/kit';
import { PiCamera, PiPencilSimple, PiTrash, PiArrowsClockwise } from '../ui/icons';

// ------------------------------------------------------------------ схема тела

const LEVEL_FILL: Record<LoadLevel, string> = {
  none: 'var(--surface-3)', indirect: 'var(--sea-soft)', low: 'var(--warn-soft)', mid: 'var(--amber)', ok: 'var(--accent)', high: 'var(--plum)', unplanned: 'var(--iron)',
};
type Shape = { g: MuscleGroup; d: string };
const ell = (cx: number, cy: number, rx: number, ry: number) => `M${cx - rx},${cy} a${rx},${ry} 0 1,0 ${rx * 2},0 a${rx},${ry} 0 1,0 ${-rx * 2},0 Z`;
const mirror = (d: string) => d.replace(/([ML])(-?[\d.]+),/g, (_m, c, x) => `${c}${200 - +x},`);
const pair = (g: MuscleGroup, d: string): Shape[] => [{ g, d }, { g, d: mirror(d) }];
const epair = (g: MuscleGroup, cx: number, cy: number, rx: number, ry: number): Shape[] => [{ g, d: ell(cx, cy, rx, ry) }, { g, d: ell(200 - cx, cy, rx, ry) }];
const FRONT: Shape[] = [
  { g: 'traps', d: 'M78,66 L92,56 L108,56 L122,66 L112,69 L88,69 Z' },
  ...epair('delts_side', 60, 84, 7, 13),
  ...epair('delts_front', 73, 81, 9, 12),
  ...pair('chest', 'M83,71 L99,71 L99,103 L88,104 L80,98 L79,82 Z'),
  ...epair('biceps', 60, 114, 7, 16),
  ...epair('forearms', 54, 150, 6, 18),
  { g: 'abs', d: 'M89,107 L111,107 L111,166 L100,170 L89,166 Z' },
  ...pair('obliques', 'M79,104 L87,107 L87,164 L81,158 L78,132 Z'),
  ...epair('quads', 87, 222, 11, 38),
];
const BACK: Shape[] = [
  { g: 'traps', d: 'M100,52 L124,66 L110,96 L100,104 L90,96 L76,66 Z' },
  ...epair('delts_side', 60, 84, 7, 13),
  ...epair('delts_rear', 73, 81, 9, 12),
  ...pair('upper_back', 'M82,72 L89,88 L94,104 L84,104 L79,90 Z'),
  ...pair('lats', 'M80,106 L95,106 L96,140 L86,150 L79,130 Z'),
  { g: 'erectors', d: 'M96,106 L104,106 L106,166 L100,170 L94,166 Z' },
  ...epair('triceps', 60, 114, 7, 16),
  ...epair('forearms', 54, 150, 6, 18),
  ...epair('glutes', 88, 182, 12, 14),
  ...epair('hamstrings', 87, 232, 10, 32),
  ...epair('calves', 88, 292, 7, 22),
];
// контур тела (без групп мышц): голова, шея, корпус, руки, ноги
const SILHOUETTE = [
  ell(100, 30, 17, 19), 'M92,48 L108,48 L108,58 L92,58 Z',
  'M70,64 L130,64 L136,90 L124,104 L122,170 L128,200 L124,270 L118,330 L106,330 L102,200 L98,200 L94,330 L82,330 L76,270 L72,200 L78,170 L76,104 L64,90 Z',
  'M66,70 L54,96 L50,130 L46,170 L56,172 L62,132 L70,100 Z', 'M134,70 L146,96 L150,130 L154,170 L144,172 L138,132 L130,100 Z',
];

function BodyMap({ side, stats, sel, onPick }: { side: 'front' | 'back'; stats: Record<string, MuscleStat>; sel: MuscleGroup | null; onPick: (g: MuscleGroup) => void }) {
  const shapes = side === 'front' ? FRONT : BACK;
  return (
    <figure className="bodymap">
      <svg viewBox="40 8 120 330" role="group" aria-label={side === 'front' ? 'Схема тела спереди' : 'Схема тела сзади'}>
        {SILHOUETTE.map((d, i) => <path key={i} d={d} className="sil" />)}
        {shapes.map((s, i) => {
          const st = stats[s.g];
          return (
            <path key={i} d={s.d} className={`mg${sel === s.g ? ' sel' : ''}${st?.priority ? ' prio' : ''}`} style={{ fill: LEVEL_FILL[st?.level ?? 'none'] }}
              role="button" tabIndex={0} aria-label={`${MUSCLE_LABELS[s.g]}: ${LOAD_LABELS[st?.level ?? 'none']}`}
              onClick={() => onPick(s.g)} onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onPick(s.g); } }}>
              <title>{MUSCLE_LABELS[s.g]}</title>
            </path>
          );
        })}
      </svg>
      <figcaption>{side === 'front' ? 'Спереди' : 'Сзади'}</figcaption>
    </figure>
  );
}

export function MuscleSection() {
  const data = useApp();
  const today = useToday();
  const [period, setPeriod] = useState<'week' | '4w' | 'month'>('week');
  const [sel, setSel] = useState<MuscleGroup | null>(null);
  const range = useMemo(() => {
    const mon = weekStart(today);
    return period === 'week' ? { from: mon, to: addDays(mon, 6) } : period === '4w' ? { from: addDays(mon, -21), to: addDays(mon, 6) } : { from: `${today.slice(0, 8)}01`, to: today };
  }, [period, today]);
  const stats = useMemo(() => muscleStats(data, range.from, range.to, today), [data, range.from, range.to, today]);
  const byG = Object.fromEntries(stats.map((s) => [s.group, s]));
  const weeks = useMemo(() => muscleWeeks(data, today, 8), [data, today]);
  const months = useMemo(() => muscleMonths(data, today), [data, today]);
  const cur = sel ? byG[sel] : null;
  const anyActual = stats.some((s) => s.directSets + s.indirectSets > 0);
  return (
    <>
    <div className="cols">
      <div className="stack">
        <div className="card">
          <div className="card-head">
            <h2>Мышечный баланс</h2>
            <Seg value={period} onChange={setPeriod} label="Период" options={[{ value: 'week', label: 'Неделя' }, { value: '4w', label: '4 недели' }, { value: 'month', label: 'Месяц' }]} />
          </div>
          <p className="muted small mt0">{fmtFull(range.from)} — {fmtFull(range.to)}. Цвет — фактические прямые подходы в сравнении с вашим планом на дни, срок которых наступил. Это не оценка восстановления мышц.</p>
          {!anyActual && <Note kind="plain">Отмеченных подходов за период пока нет — схема покажет нагрузку после первых тренировок. Быстрая отметка без подходов в подходы не засчитывается.</Note>}
          <div className="bodymaps">
            <BodyMap side="front" stats={byG} sel={sel} onPick={setSel} />
            <BodyMap side="back" stats={byG} sel={sel} onPick={setSel} />
          </div>
          <div className="legend">
            {(['ok', 'mid', 'low', 'high', 'unplanned', 'indirect', 'none'] as LoadLevel[]).map((l) => <span key={l}><i style={{ background: LEVEL_FILL[l] }} />{LOAD_LABELS[l]}</span>)}
            <span><i className="prio-mark" />приоритетная группа</span>
          </div>
        </div>
      </div>
      <div className="stack sticky-col">
        <div className="card">
          {!cur ? <p className="muted mt0">Нажмите на группу мышц на схеме или в таблице, чтобы увидеть упражнения и динамику.</p> : (
            <>
              <div className="card-head"><h3>{MUSCLE_LABELS[cur.group]}</h3>{cur.priority && <span className="chip iron">приоритет</span>}</div>
              <p className="small mt0">{LOAD_LABELS[cur.level]}{cur.pct != null ? ` — ${cur.pct} %` : ''}. Прямых подходов: <b>{cur.directSets}</b> из {cur.plannedDirect} по плану; косвенных: {cur.indirectSets}{cur.plannedIndirect ? ` из ${cur.plannedIndirect}` : ''}.</p>
              <p className="small">Последняя тренировка: {cur.lastDate ? `${fmtFull(cur.lastDate)} (${diffDays(today, cur.lastDate)} дн. назад)` : 'нет отметок'}.</p>
              {cur.exercises.length === 0 ? <p className="muted small">В плане и в отметках периода упражнений на эту группу нет.</p> : (
                <div className="list">
                  {cur.exercises.map((e) => (
                    <a key={`${e.exerciseId}${e.direct}`} className="li" href={href(`/exercise/${e.exerciseId}`)}>
                      <span className="grow"><b>{exerciseName(e.exerciseId)}</b><span className="small muted" style={{ display: 'block' }}>{e.direct ? 'прямо' : 'косвенно'} · подходов {e.sets}{e.plannedSets ? ` из ${e.plannedSets}` : ''}</span></span>
                    </a>
                  ))}
                </div>
              )}
              <h4>По неделям (прямые / косвенные)</h4>
              <div className="weekbars" role="img" aria-label={`Подходы по неделям: ${weeks.map((w) => `${fmtShort(w.from)} ${w.stats.find((x) => x.group === cur.group)!.directSets}`).join(', ')}`}>
                {weeks.map((w) => {
                  const s = w.stats.find((x) => x.group === cur.group)!;
                  const max = Math.max(1, ...weeks.map((x) => { const y = x.stats.find((z) => z.group === cur.group)!; return Math.max(y.directSets + y.indirectSets, y.plannedDirect); }));
                  return (
                    <div key={w.from} className="wb">
                      <div className="wb-col">
                        {s.plannedDirect > 0 && <span className="wb-plan" style={{ bottom: `${(s.plannedDirect / max) * 100}%` }} />}
                        <span className="wb-ind" style={{ height: `${(s.indirectSets / max) * 100}%` }} />
                        <span className="wb-dir" style={{ height: `${(s.directSets / max) * 100}%` }} />
                      </div>
                      <small>{fmtShort(w.from)}</small>
                      <small className="num">{s.directSets}/{s.indirectSets}</small>
                    </div>
                  );
                })}
              </div>
              <p className="hint">Черта — план прямых подходов на неделю. Месяц: {months.cur.find((x) => x.group === cur.group)!.directSets} прямых (прошлый месяц — {months.prev.find((x) => x.group === cur.group)!.directSets}).</p>
            </>
          )}
        </div>
      </div>
    </div>
    <div className="card" style={{ marginTop: 16 }}>
          <h3>Все группы</h3>
          <div className="table-wrap">
            <table className="table">
              <thead><tr><th>Группа</th><th className="n">Прямые</th><th className="n">План</th><th className="n">Косвенные</th><th className="n">Трен.</th><th>Последняя</th></tr></thead>
              <tbody>
                {stats.map((s) => (
                  <tr key={s.group} onClick={() => setSel(s.group)} style={{ cursor: 'pointer' }} className={sel === s.group ? 'sel' : ''}>
                    <td><i className="dot-lvl" style={{ background: LEVEL_FILL[s.level] }} /> {MUSCLE_LABELS[s.group]}{s.priority ? ' ★' : ''}</td>
                    <td className="n">{s.directSets}</td><td className="n">{s.plannedDirect || '—'}</td><td className="n">{s.indirectSets}</td><td className="n">{s.trainings}{s.quickTrainings ? `+${s.quickTrainings}` : ''}</td>
                    <td className="small">{s.lastDate ? `${fmtShort(s.lastDate)} (${diffDays(today, s.lastDate)} дн.)` : '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="hint">Прямые и косвенные подходы не складываются. «+N» — тренировки с быстрой отметкой: подходы не записаны. ★ — приоритет (плечи, спина, грудь, руки).</p>
        </div>
    </>
  );
}

// ------------------------------------------------------------------ мои параметры

function MiniChart({ points, unit }: { points: { date: ISODate; value: number }[]; unit: string }) {
  if (points.length < 2) return null;
  const W = 300, H = 90, p = 8;
  const ys = points.map((x) => x.value);
  let lo = Math.min(...ys), hi = Math.max(...ys);
  if (hi - lo < 1) { lo -= 0.5; hi += 0.5; }
  const span = Math.max(1, diffDays(points[points.length - 1].date, points[0].date));
  const x = (d: ISODate) => p + (diffDays(d, points[0].date) / span) * (W - 2 * p);
  const y = (v: number) => p + ((hi - v) / (hi - lo)) * (H - 2 * p);
  return (
    <svg className="chart-svg mini" viewBox={`0 0 ${W} ${H}`} role="img" aria-label={points.map((q) => `${fmtShort(q.date)} ${fmtNum(q.value)} ${unit}`).join(', ')}>
      <path className="line" d={points.map((q, i) => `${i ? 'L' : 'M'}${x(q.date).toFixed(1)},${y(q.value).toFixed(1)}`).join(' ')} />
      {points.map((q) => <circle key={q.date} className="dot" r={3.5} cx={x(q.date)} cy={y(q.value)} />)}
    </svg>
  );
}

export function ParamsSection() {
  const data = useApp();
  const today = useToday();
  const [open, setOpen] = useState<MeasureKind | 'weight' | null>(null);
  const r = remindersOf(data.settings);
  const wa = useMemo(() => weightAnalytics(data, today), [data, today]);
  const rows = MEASURES.map((m) => ({ m, st: measureStat(measureSeries(data, m.kind)) }));
  return (
    <div className="stack">
      <Note kind="plain">Все параметры необязательны. Измеряйте в одно и то же время, одной лентой, на расслабленных мышцах — тогда изменения честные. Напоминания: взвешивание {r.weigh.enabled ? r.weigh.weekdays.map((d) => ['пн', 'вт', 'ср', 'чт', 'пт', 'сб', 'вс'][d - 1]).join('/') : 'выключено'}, талия {r.waist.enabled ? 'раз в неделю' : 'выключено'}, остальные {r.measure.enabled ? `${r.measure.dayOfMonth}-го числа` : 'выключены'} — меняются в настройках.</Note>
      <div className="params">
        <button className="param" onClick={() => setOpen('weight')}>
          <span className="p-name">Вес</span>
          <span className="p-val num">{wa.last ? fmtKg(wa.last.kg) : '—'}</span>
          <span className="p-sub">{wa.last ? `${fmtShort(wa.last.date)}${wa.points.length > 1 ? ` · ${fmtSigned(Math.round((wa.last.kg - wa.points[wa.points.length - 2].kg) * 10) / 10)} к пред., ${fmtSigned(Math.round((wa.last.kg - wa.points[0].kg) * 10) / 10)} к первому` : ''}` : 'нет записей'}</span>
        </button>
        {rows.map(({ m, st }) => (
          <button key={m.kind} className="param" onClick={() => setOpen(m.kind)}>
            <span className="p-name">{m.short}</span>
            <span className="p-val num">{st.last ? `${fmtNum(st.last.value)} см` : '—'}</span>
            <span className="p-sub">{st.last ? `${fmtShort(st.last.date)}${st.deltaPrev != null ? ` · ${fmtSigned(st.deltaPrev)} к пред.` : ''}${st.deltaFirst != null && st.count > 2 ? `, ${fmtSigned(st.deltaFirst)} к первому` : ''}` : 'не измерялось'}</span>
          </button>
        ))}
      </div>
      {open && <ParamSheet kind={open} onClose={() => setOpen(null)} />}
    </div>
  );
}

function ParamSheet({ kind, onClose }: { kind: MeasureKind | 'weight'; onClose: () => void }) {
  const data = useApp();
  const today = useToday();
  const [val, setVal] = useState('');
  const [date, setDate] = useState(today);
  const [edit, setEdit] = useState<string | null>(null);
  const isW = kind === 'weight';
  const info = isW ? null : MEASURES.find((m) => m.kind === kind)!;
  const pts = isW ? Object.values(data.weights).map((w) => ({ id: w.id, date: w.date, value: w.kg })).sort((a, b) => a.date.localeCompare(b.date)) : measureSeries(data, kind as MeasureKind);
  const st = measureStat(pts);
  const unit = isW ? 'кг' : 'см';
  const add = () => {
    const v = parseNum(val);
    const ok = v != null && (isW ? v >= 30 && v <= 300 : v >= 5 && v <= 300);
    if (!ok || !isISODate(date)) return toast(`Проверьте значение (${unit}) и дату`);
    const r = Math.round(v! * 10) / 10;
    if (edit) { isW ? A.updateWeight(edit, date, r) : A3.updateMeasurement(edit, { date, value: r }); setEdit(null); }
    else if (isW) A.addWeight(date, r); else A3.addMeasurement(date, kind as MeasureKind, r);
    setVal(''); setDate(today);
    toast('Сохранено');
  };
  return (
    <Sheet open onClose={onClose} title={isW ? 'Вес' : info!.label} wide>
      <p className="small mt0"><b>Как измерять:</b> {isW ? WEIGH_HOW : info!.how}</p>
      <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
        <input className="input num-input" style={{ width: 120 }} inputMode="decimal" placeholder={unit} aria-label={`Значение, ${unit}`} value={val} onChange={(e) => setVal(e.target.value)} />
        <input className="input" type="date" style={{ width: 'auto' }} value={date} max={today} onChange={(e) => setDate(e.target.value)} aria-label="Дата" />
        <button className="btn primary" onClick={add}>{edit ? 'Сохранить исправление' : 'Добавить'}</button>
        {edit && <button className="btn" onClick={() => { setEdit(null); setVal(''); setDate(today); }}>Отмена</button>}
      </div>
      {pts.length >= 2 && <MiniChart points={pts} unit={unit} />}
      {st.last && <p className="small">Последнее: <b>{fmtNum(st.last.value)} {unit}</b> ({fmtFull(st.last.date)}){st.deltaPrev != null ? `; к предыдущему ${fmtSigned(st.deltaPrev)} ${unit}` : ''}{st.deltaFirst != null ? `; к первому (${fmtShort(st.first!.date)}) ${fmtSigned(st.deltaFirst)} ${unit}` : ''}.</p>}
      <div className="list">
        {pts.slice().reverse().slice(0, 30).map((p) => (
          <div className="li" key={p.id}>
            <span className="grow"><b className="num">{fmtNum(p.value)} {unit}</b> <span className="muted small">{fmtFull(p.date)}</span></span>
            <button className="icon-btn" aria-label="Исправить" onClick={() => { setEdit(p.id); setVal(String(p.value).replace('.', ',')); setDate(p.date); }}><PiPencilSimple /></button>
            <button className="icon-btn" aria-label="Удалить" onClick={() => { if (confirm(`Удалить запись ${fmtNum(p.value)} ${unit} от ${fmtShort(p.date)}?`)) { isW ? A.deleteWeight(p.id) : A3.deleteMeasurement(p.id); } }}><PiTrash /></button>
          </div>
        ))}
      </div>
    </Sheet>
  );
}

// ------------------------------------------------------------------ аналитика веса

export function WeightAnalyticsCard() {
  const data = useApp();
  const today = useToday();
  const a = useMemo(() => weightAnalytics(data, today), [data, today]);
  const waist = measureSeries(data, 'waist');
  const ws = measureStat(waist);
  const f = (x: number | null, n: number) => (x == null ? 'нет данных' : `${fmtNum(x)} кг${n < 3 ? ` (${n} изм.)` : ''}`);
  return (
    <div className="card">
      <h3>Аналитика веса</h3>
      <table className="table"><tbody>
        <tr><td>Среднее за 7 дней</td><td className="n">{f(a.avg7, a.n7)}</td></tr>
        <tr><td>Среднее за 14 дней</td><td className="n">{f(a.avg14, a.n14)}</td></tr>
        <tr><td>Среднее за 30 дней</td><td className="n">{f(a.avg30, a.n30)}</td></tr>
        <tr><td>Неделя к прошлой (средние)</td><td className="n">{a.weekChange != null ? `${fmtSigned(a.weekChange)} кг` : 'нет данных'}</td></tr>
        <tr><td>30 дней к прошлым 30</td><td className="n">{a.monthChange != null ? `${fmtSigned(a.monthChange)} кг` : 'нет данных'}</td></tr>
        <tr><td>Темп по тренду</td><td className="n">{a.ratePerWeek != null ? `${fmtSigned(a.ratePerWeek, 2)} кг/нед` : 'нет данных'}</td></tr>
        <tr><td>Путь к цели</td><td className="n">{a.goalPct != null ? `${a.goalPct} %` : '—'}</td></tr>
        <tr><td>Прогноз достижения цели</td><td className="n">{a.forecast ? `≈ ${fmtFull(a.forecast.date)} (${a.forecast.weeks} нед.)` : 'не строится'}</td></tr>
        <tr><td>Талия</td><td className="n">{ws.last ? `${fmtNum(ws.last.value)} см${ws.deltaFirst != null ? ` (${fmtSigned(ws.deltaFirst)} с ${fmtShort(ws.first!.date)})` : ''}` : 'нет замеров'}</td></tr>
      </tbody></table>
      {a.warnings.map((w, i) => <p key={i} className="hint">{w}</p>)}
      {a.forecast && <p className="hint">Прогноз — продолжение текущего темпа; он меняется с каждым взвешиванием и не является обещанием.</p>}
      {a.afterTrip.length > 0 && <p className="hint">Взвешивания сразу после поездок ({a.afterTrip.map(fmtShort).join(', ')}): рост веса после перелёта или ресторанной еды часто связан с задержкой воды и соли. Одно повышение — не доказательство набора жира; смотрите на средние за 7–14 дней.</p>}
    </div>
  );
}

// ------------------------------------------------------------------ дневник самочувствия

const SCALES: { k: 'sleepQuality' | 'energy' | 'fatigue' | 'appetite' | 'stress' | 'soreness'; label: string; lo: string; hi: string }[] = [
  { k: 'sleepQuality', label: 'Качество сна', lo: 'плохо', hi: 'отлично' },
  { k: 'energy', label: 'Энергия', lo: 'мало', hi: 'много' },
  { k: 'fatigue', label: 'Усталость', lo: 'нет', hi: 'сильная' },
  { k: 'appetite', label: 'Аппетит', lo: 'слабый', hi: 'сильный' },
  { k: 'stress', label: 'Стресс', lo: 'нет', hi: 'сильный' },
  { k: 'soreness', label: 'Мышечная болезненность', lo: 'нет', hi: 'сильная' },
];

export function WellbeingSheet({ date, onClose }: { date: ISODate | null; onClose: () => void }) {
  const data = useApp();
  const cur = date ? data.wellbeing?.[date] : null;
  const [r, setR] = useState<Omit<WellbeingRec, 'updatedAt'>>(() => ({ pains: [], ...(cur ?? {}), date: date ?? '' }));
  useEffect(() => { if (date) setR({ pains: [], ...(data.wellbeing?.[date] ?? {}), date }); }, [date]);
  if (!date) return null;
  const pains = r.pains ?? [];
  const setPain = (area: PainArea, intensity: number | null) => setR({ ...r, pains: intensity == null ? pains.filter((p) => p.area !== area) : [...pains.filter((p) => p.area !== area), { area, intensity }] });
  const save = () => { A3.saveWellbeing({ ...r, date }); toast('Сохранено'); onClose(); };
  return (
    <Sheet open onClose={onClose} title={`Самочувствие, ${fmtFull(date)}`} wide>
      <p className="muted small" style={{ marginTop: 0 }}>Всё необязательно. Это ваш дневник, а не диагностика: приложение не ставит диагнозов.</p>
      <div className="row" style={{ gap: 8 }}>
        <span className="field-label" style={{ margin: 0 }}>Сон, часов</span>
        <input className="input" style={{ width: 80 }} inputMode="decimal" aria-label="Сон, часов" value={r.sleepHours ?? ''} onChange={(e) => { const v = parseNum(e.target.value); setR({ ...r, sleepHours: v != null && v >= 0 && v <= 24 ? v : null }); }} />
      </div>
      {SCALES.map((s) => (
        <div className="field" key={s.k} style={{ margin: '8px 0 0' }}>
          <span className="field-label">{s.label} <span className="muted">(1 — {s.lo}, 5 — {s.hi})</span></span>
          <div className="seg" role="group" aria-label={s.label}>{[1, 2, 3, 4, 5].map((v) => <button key={v} type="button" aria-pressed={r[s.k] === v} onClick={() => setR({ ...r, [s.k]: r[s.k] === v ? null : v })}>{v}</button>)}</div>
        </div>
      ))}
      <Switch checked={!!r.sick} onChange={(v) => setR({ ...r, sick: v })} label="Болею / нездоровится" hint="Чтобы поставить тренировки на паузу, используйте «Заболел(а)» в разделе «Тренировки»" />
      <div className="field">
        <span className="field-label">Боль в суставах или спине (0–10)</span>
        <div className="stack" style={{ gap: 6 }}>
          {(['knees', 'lower_back', 'shoulders', 'elbows', 'wrists', 'neck', 'hips', 'ankles', 'other'] as PainArea[]).map((a) => {
            const p = pains.find((x) => x.area === a);
            return (
              <div className="row nowrap" key={a} style={{ gap: 8 }}>
                <span style={{ width: 150 }} className="small">{PAIN_AREA_LABELS[a]}</span>
                <input type="range" min={0} max={10} value={p?.intensity ?? 0} aria-label={`${PAIN_AREA_LABELS[a]}: интенсивность`} className="grow" onChange={(e) => { const v = +e.target.value; setPain(a, v === 0 ? null : v); }} />
                <b className="num" style={{ width: 24, textAlign: 'right' }}>{p?.intensity ?? 0}</b>
              </div>
            );
          })}
        </div>
        {pains.some((p) => p.intensity >= 1) && <p className="hint">С болью: упражнение, которое её усиливает, можно пропустить прямо в тренировке — тренировка не отменится. Нагрузку не повышайте.</p>}
      </div>
      <label className="field"><span className="field-label">Комментарий</span><textarea className="input" value={r.comment ?? ''} onChange={(e) => setR({ ...r, comment: e.target.value })} /></label>
      <div className="btn-row"><button className="btn primary" onClick={save}>Сохранить</button><button className="btn" onClick={onClose}>Отмена</button></div>
    </Sheet>
  );
}

export function WellbeingSection() {
  const data = useApp();
  const today = useToday();
  const [d, setD] = useState<ISODate | null>(null);
  const days = Array.from({ length: 14 }, (_, i) => addDays(today, -i));
  return (
    <div className="cols">
      <div className="card">
        <div className="card-head"><h2>Дневник самочувствия</h2><button className="btn primary small" onClick={() => setD(today)}>Заполнить за сегодня</button></div>
        <p className="muted small mt0">Необязательно. Сон, энергия, усталость, аппетит, стресс, болезненность, боль в суставах — для вас и для отчёта ChatGPT.</p>
        <div className="list">
          {days.map((x) => {
            const w = data.wellbeing?.[x];
            return (
              <button key={x} className="li" style={{ width: '100%', textAlign: 'left', background: 'none', border: 0 }} onClick={() => setD(x)}>
                <span className="num" style={{ width: 66 }}>{fmtShort(x)}</span>
                <span className="grow small">{w ? [w.sleepHours != null ? `сон ${fmtNum(w.sleepHours)} ч` : null, w.energy ? `энергия ${w.energy}` : null, w.fatigue ? `усталость ${w.fatigue}` : null, w.stress ? `стресс ${w.stress}` : null, w.soreness ? `болезн. ${w.soreness}` : null, w.sick ? 'нездоровится' : null, ...(w.pains ?? []).map((p) => `${PAIN_AREA_LABELS[p.area].toLowerCase()} ${p.intensity}/10`)].filter(Boolean).join(' · ') || 'комментарий' : <span className="muted">нет записи</span>}</span>
              </button>
            );
          })}
        </div>
      </div>
      <WellbeingSheet date={d} onClose={() => setD(null)} />
    </div>
  );
}

// ------------------------------------------------------------------ камера с прошлым снимком

function useUrl(id: string | null, kind: 'thumb' | 'full' = 'full') {
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => { let alive = true; if (id) photoURL(id, kind).then((u) => alive && setUrl(u)); else setUrl(null); return () => { alive = false; }; }, [id, kind]);
  return url;
}

export function GhostCamera({ open, onClose, date, pose }: { open: boolean; onClose: () => void; date: ISODate; pose: PhotoPose | null }) {
  const data = useApp();
  const video = useRef<HTMLVideoElement>(null);
  const [facing, setFacing] = useState<'user' | 'environment'>('user');
  const [err, setErr] = useState<string | null>(null);
  const [opacity, setOpacity] = useState(35);
  const [delay, setDelay] = useState(10);
  const [count, setCount] = useState<number | null>(null);
  const prev = Object.values(data.photos).filter((p) => (pose ? p.pose === pose : true)).sort((a, b) => (a.date + a.createdAt < b.date + b.createdAt ? 1 : -1))[0] ?? null;
  const ghost = useUrl(prev?.id ?? null);
  useEffect(() => {
    if (!open) return;
    let stream: MediaStream | null = null;
    setErr(null);
    (async () => {
      try {
        if (!navigator.mediaDevices?.getUserMedia) throw new Error('no');
        stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: facing, width: { ideal: 1920 }, height: { ideal: 1920 } }, audio: false });
        if (video.current) { video.current.srcObject = stream; await video.current.play().catch(() => {}); }
      } catch {
        setErr('Камера недоступна в этом режиме. Разрешите доступ к камере в настройках Safari или выберите фото кнопкой «Выбрать или снять фото».');
      }
    })();
    return () => { stream?.getTracks().forEach((t) => t.stop()); };
  }, [open, facing]);
  const shoot = async () => {
    const v = video.current;
    if (!v || !v.videoWidth) return;
    const c = document.createElement('canvas');
    c.width = v.videoWidth; c.height = v.videoHeight;
    const ctx = c.getContext('2d')!;
    if (facing === 'user') { ctx.translate(c.width, 0); ctx.scale(-1, 1); }
    ctx.drawImage(v, 0, 0);
    const blob: Blob | null = await new Promise((res) => c.toBlob(res, 'image/jpeg', 0.92));
    if (!blob) return toast('Не удалось сделать снимок');
    await A.addPhoto(new File([blob], `photo-${date}.jpg`, { type: 'image/jpeg' }), date, pose);
    toast('Фото сохранено');
    onClose();
  };
  const start = () => {
    if (!delay) return void shoot();
    let n = delay;
    setCount(n);
    const t = setInterval(() => { n--; if (n <= 0) { clearInterval(t); setCount(null); void shoot(); } else setCount(n); }, 1000);
  };
  if (!open) return null;
  return (
    <Sheet open onClose={onClose} title={`Снимок${pose ? `: ${POSE_LABELS[pose]}` : ''}, ${fmtShort(date)}`} wide>
      {err ? <Note kind="warn">{err}</Note> : (
        <div className="ghostcam">
          <video ref={video} playsInline muted style={{ transform: facing === 'user' ? 'scaleX(-1)' : undefined }} />
          {ghost && <img src={ghost} alt="" style={{ opacity: opacity / 100 }} />}
          {count != null && <span className="count num">{count}</span>}
        </div>
      )}
      {prev ? <p className="hint">Полупрозрачно — прошлый снимок{pose ? ` (${POSE_LABELS[pose]})` : ''} от {fmtFull(prev.date)}: встаньте так же. Он не сохраняется в новый снимок.</p> : <p className="hint">Прошлых снимков{pose ? ` в положении «${POSE_LABELS[pose]}»` : ''} нет — наложения не будет.</p>}
      <div className="row" style={{ gap: 10, flexWrap: 'wrap' }}>
        {ghost && <label className="row nowrap small" style={{ gap: 6 }}>Прозрачность <input type="range" min={0} max={80} value={opacity} onChange={(e) => setOpacity(+e.target.value)} /></label>}
        <Seg value={delay} onChange={setDelay} label="Таймер" options={[{ value: 0, label: 'сразу' }, { value: 3, label: '3 с' }, { value: 10, label: '10 с' }]} />
        <button className="btn small" onClick={() => setFacing(facing === 'user' ? 'environment' : 'user')}><PiArrowsClockwise /> Камера</button>
      </div>
      <div className="btn-row" style={{ marginTop: 12 }}>
        <button className="btn primary" disabled={!!err || count != null} onClick={start}><PiCamera /> Снять</button>
        <button className="btn" onClick={onClose}>Закрыть</button>
      </div>
    </Sheet>
  );
}

/** Вес и замеры на дату снимка (только фактические, не старше 14 дней). */
export function PhotoFacts({ p }: { p: PhotoMeta }) {
  const data = useApp();
  const w = valueOn(Object.values(data.weights).map((x) => ({ date: x.date, value: x.kg })).sort((a, b) => a.date.localeCompare(b.date)), p.date);
  const ms = (['waist', 'chest', 'shoulders', 'biceps_l', 'biceps_r'] as MeasureKind[]).map((k) => ({ k, v: valueOn(measureSeries(data, k), p.date, 21) })).filter((x) => x.v);
  return (
    <span className="small muted" style={{ display: 'block' }}>
      {w ? `вес ${fmtNum(w.value)} кг${w.date !== p.date ? ` (${fmtShort(w.date)})` : ''}` : 'вес на эту дату не записан'}
      {ms.map((x) => ` · ${MEASURE_LABEL[x.k].replace('Обхват ', '').replace(' (на уровне пупка)', '')} ${fmtNum(x.v!.value)} см`).join('')}
    </span>
  );
}

/** Сравнение по датам: выбор любых двух дат и положения. */
export function useDatePair(photos: PhotoMeta[], pose: PhotoPose | 'any') {
  const list = photos.filter((p) => pose === 'any' || p.pose === pose).sort((a, b) => a.date.localeCompare(b.date) || a.createdAt.localeCompare(b.createdAt));
  const dates = [...new Set(list.map((p) => p.date))];
  return { list, dates };
}

export function PhotoSessionNote() {
  const data = useApp();
  const r = remindersOf(data.settings);
  return r.photoSession.enabled ? <p className="hint">Фотосессия раз в месяц ({r.photoSession.dayOfMonth}-го числа): спереди, сбоку слева, сбоку справа, со спины — при одинаковом свете и в одной одежде.</p> : null;
}

export { Empty };
