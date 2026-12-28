// Версия 3.0: подробности упражнения на экране тренировки — сложность 1–5, подходы (факт, кг, RIR, боль, комментарий),
// пропуск упражнения без отмены тренировки, рекомендация по нагрузке с подтверждением.
import { useMemo, useState } from 'react';
import { useApp } from '../state/store';
import * as A from '../state/actions';
import * as A3 from '../state/actions3';
import type { Difficulty, ExerciseLog, PainArea, SetLog, TemplateItem, TrainingLog } from '../state/types';
import { PAIN_AREA_LABELS, RPE_LABELS } from '../state/types';
import { recommend } from '../domain/progression';
import { equipmentOf } from '../domain/exercises';
import { templateVersionFor, exerciseName } from '../domain/templates';
import { addDays, fmtDayMonth } from '../lib/dates';
import { today as todayFn } from '../lib/clock';
import { Sheet, toast } from '../ui/kit';

export const rpeToDifficulty = (r: number | null): Difficulty | null => (r == null ? null : r <= 2 ? 'easy' : r === 3 ? 'ok' : 'hard');
const DIFF_TO_RPE: Record<Difficulty, number> = { easy: 2, ok: 3, hard: 4 };
export function rpeOf(el?: ExerciseLog | null): number | null { return el?.rpe ?? (el?.difficulty ? DIFF_TO_RPE[el.difficulty] : null); }

/** Шкала сложности из пяти ступеней. */
export function RpeScale({ value, onChange, label = 'Сложность' }: { value: number | null; onChange: (v: number | null) => void; label?: string }) {
  return (
    <div className="seg rpe" role="group" aria-label={label}>
      {[1, 2, 3, 4, 5].map((r) => (
        <button key={r} type="button" aria-pressed={value === r} title={RPE_LABELS[r]} onClick={() => onChange(value === r ? null : r)}>
          <b className="num">{r}</b><small>{RPE_LABELS[r]}</small>
        </button>
      ))}
    </div>
  );
}

export function ExerciseDifficulty({ el, ensure, idx }: { el?: ExerciseLog; ensure: () => TrainingLog | null; idx: number }) {
  const v = rpeOf(el);
  return (
    <div className="field" style={{ margin: 0 }}>
      <span className="field-label">Как далось (необязательно){v ? ` — ${RPE_LABELS[v].toLowerCase()}` : ''}</span>
      <RpeScale value={v} onChange={(r) => { const l = ensure(); if (l) A.updateExerciseLog(l.id, idx, { rpe: r, difficulty: rpeToDifficulty(r) }); }} />
    </div>
  );
}

/** Подробности по каждому подходу — всё необязательно; пустое поле — «не записано». */
export function SetDetails({ it, idx, el, ensure, isBell, isTime }: { it: TemplateItem; idx: number; el?: ExerciseLog; ensure: () => TrainingLog | null; isBell: boolean; isTime: boolean }) {
  const app = useApp();
  const [open, setOpen] = useState(false);
  const bells = equipmentOf(app).kettlebellsKg;
  const n = el?.sets.length ?? it.sets;
  const rows: SetLog[] = Array.from({ length: n }, (_, i) => el?.setLogs?.[i] ?? { done: !!el?.sets[i], reps: el?.reps?.[i] ?? null });
  const filled = (el?.setLogs ?? []).filter((x) => x && (x.kg != null || x.rir != null || x.rpe != null || x.pain || x.comment)).length;
  const upd = (si: number, patch: Partial<SetLog>) => { const l = ensure(); if (l) A3.updateSetLog(l.id, idx, si, patch); };
  return (
    <div className="setdet">
      <button className="btn ghost small" style={{ paddingLeft: 0 }} aria-expanded={open} onClick={() => setOpen(!open)}>
        {open ? 'Скрыть подробности подходов' : `Подробнее по подходам${filled ? ` (записано: ${filled})` : ''}`}
      </button>
      {open && (
        <div className="stack" style={{ gap: 10 }}>
          {rows.map((r, si) => (
            <div key={si} className="setdet-row">
              <div className="row between"><b>Подход {si + 1}</b><span className="muted small">{r.done ? 'выполнен' : 'не отмечен'}</span></div>
              <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
                {it.minutes != null ? (
                  <label className="row nowrap" style={{ gap: 4 }}>
                    <span className="small muted">Минут</span>
                    <input className="input num-input" style={{ width: 64 }} inputMode="decimal" aria-label={`Подход ${si + 1}: минут`} placeholder="—"
                      value={r.seconds != null ? Math.round(r.seconds / 6) / 10 : ''}
                      onChange={(e) => { const v = parseFloat(e.target.value.replace(',', '.')); upd(si, { seconds: Number.isFinite(v) && v > 0 && v < 600 ? Math.round(v * 60) : null }); }} />
                  </label>
                ) : (
                  <label className="row nowrap" style={{ gap: 4 }}>
                    <span className="small muted">{isTime ? 'Секунд' : 'Повторов'}</span>
                    <input className="input num-input" style={{ width: 64 }} inputMode="numeric" aria-label={`Подход ${si + 1}: ${isTime ? 'секунд' : 'повторов'}`}
                      value={(isTime ? r.seconds ?? r.reps : r.reps) ?? ''} placeholder="—"
                      onChange={(e) => { const v = parseInt(e.target.value, 10); const x = Number.isFinite(v) && v >= 0 && v < 1000 ? v : null; upd(si, isTime ? { seconds: x, reps: null } : { reps: x }); }} />
                  </label>
                )}
                {isBell && (
                  <div className="chips" role="group" aria-label={`Подход ${si + 1}: гиря`}>
                    {bells.map((kg) => <button key={kg} className={`chip${r.kg === kg ? ' iron' : ''}`} aria-pressed={r.kg === kg} onClick={() => upd(si, { kg: r.kg === kg ? null : kg })}>{kg} кг</button>)}
                  </div>
                )}
              </div>
              <div className="row" style={{ gap: 6, flexWrap: 'wrap' }}>
                <span className="small muted">В запасе (RIR):</span>
                <div className="chips" role="group" aria-label={`Подход ${si + 1}: повторов в запасе`}>
                  {[0, 1, 2, 3, 4].map((x) => <button key={x} className={`chip${r.rir === x ? ' iron' : ''}`} aria-pressed={r.rir === x} onClick={() => upd(si, { rir: r.rir === x ? null : x })}>{x === 4 ? '4+' : x}</button>)}
                </div>
              </div>
              <RpeScale value={r.rpe ?? null} label={`Подход ${si + 1}: сложность`} onChange={(v) => upd(si, { rpe: v })} />
              <div className="row" style={{ gap: 6, flexWrap: 'wrap' }}>
                <button className={`chip${r.pain ? ' rose' : ''}`} aria-pressed={!!r.pain} onClick={() => upd(si, { pain: !r.pain, painArea: r.pain ? null : r.painArea ?? null })}>Боль / дискомфорт</button>
                {r.pain && (
                  <select className="input" style={{ width: 'auto' }} aria-label="Где" value={r.painArea ?? ''} onChange={(e) => upd(si, { painArea: (e.target.value || null) as PainArea | null })}>
                    <option value="">где — не указано</option>
                    {Object.entries(PAIN_AREA_LABELS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
                  </select>
                )}
              </div>
              <input className="input" placeholder="Комментарий (необязательно)" aria-label={`Подход ${si + 1}: комментарий`} defaultValue={r.comment ?? ''}
                onBlur={(e) => { const v = e.target.value.trim() || null; if (v !== (r.comment ?? null)) upd(si, { comment: v }); }} />
            </div>
          ))}
          {rows.some((r) => r.pain) && <p className="hint" style={{ margin: 0 }}>При боли нагрузку не повышайте. Упражнение можно пропустить — тренировка продолжится.</p>}
        </div>
      )}
    </div>
  );
}

/** Пропуск упражнения (например, из-за боли) — остальная тренировка продолжается. */
export function SkipExercise({ idx, el, ensure, name }: { idx: number; el?: ExerciseLog; ensure: () => TrainingLog | null; name: string }) {
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState<'pain' | 'other'>('pain');
  const [area, setArea] = useState<PainArea | null>(null);
  const [note, setNote] = useState('');
  if (el?.skipped) {
    return (
      <div className="note plain small" style={{ margin: 0 }}>
        <div className="grow">Упражнение пропущено{el.skipped === 'pain' ? ` из-за боли${el.painArea ? ` (${PAIN_AREA_LABELS[el.painArea].toLowerCase()})` : ''}` : ''}{el.skipNote ? `: ${el.skipNote}` : ''}. Остальная тренировка продолжается.
          <div><button className="btn small" style={{ marginTop: 6 }} onClick={() => { const l = ensure(); if (l) A3.skipExercise(l.id, idx, null); }}>Вернуть упражнение</button></div>
        </div>
      </div>
    );
  }
  return (
    <>
      <button className="btn ghost small" style={{ justifySelf: 'start', paddingLeft: 0 }} onClick={() => setOpen(true)}>Пропустить упражнение</button>
      <Sheet open={open} onClose={() => setOpen(false)} title={`Пропустить: ${name}`}>
        <p className="muted" style={{ marginTop: 0 }}>Пропускается только это упражнение. Тренировка не отменяется, отмеченные подходы сохраняются.</p>
        <div className="seg full" role="group" aria-label="Причина">
          <button type="button" aria-pressed={reason === 'pain'} onClick={() => setReason('pain')}>Боль / дискомфорт</button>
          <button type="button" aria-pressed={reason === 'other'} onClick={() => setReason('other')}>Другая причина</button>
        </div>
        {reason === 'pain' && (
          <div className="chips" style={{ marginTop: 10 }} role="group" aria-label="Где">
            {(Object.keys(PAIN_AREA_LABELS) as PainArea[]).map((k) => <button key={k} className={`chip${area === k ? ' rose' : ''}`} aria-pressed={area === k} onClick={() => setArea(area === k ? null : k)}>{PAIN_AREA_LABELS[k]}</button>)}
          </div>
        )}
        <input className="input" style={{ marginTop: 10 }} placeholder="Комментарий (необязательно)" value={note} onChange={(e) => setNote(e.target.value)} />
        <div className="btn-row" style={{ marginTop: 14 }}>
          <button className="btn iron" onClick={() => { const l = ensure(); if (l) A3.skipExercise(l.id, idx, reason, reason === 'pain' ? area : null, note.trim() || null); setOpen(false); toast('Упражнение пропущено'); }}>Пропустить</button>
          <button className="btn" onClick={() => setOpen(false)}>Отмена</button>
        </div>
      </Sheet>
    </>
  );
}

/** Рекомендация по нагрузке: только предложение; программа меняется после подтверждения и со следующего дня. */
export function RecommendationCard({ it, idx, templateId, date }: { it: TemplateItem; idx: number; templateId: string; date: string }) {
  const app = useApp();
  const rec = useMemo(() => recommend(app, it, date), [app.trainingLogs, app.settings, app.sickPeriods, app.trips, it, date]);
  if (!rec) return null;
  const apply = () => {
    const from = addDays(todayFn(), 1);
    const v = templateVersionFor(app, templateId, from);
    if (!v || !rec.patch) return;
    const cur = v.template.items[idx];
    if (!cur || cur.exerciseId !== it.exerciseId) { toast('Шаблон уже изменён — рекомендация не применена'); return; }
    const nextName = rec.patch.exerciseId ? exerciseName(rec.patch.exerciseId) : null;
    if (!confirm(`Изменить шаблон «${v.template.name}» с ${fmtDayMonth(from)}: ${rec.title.toLowerCase()}${nextName ? ` (${nextName})` : ''}? Прошлые тренировки не изменятся.`)) return;
    A3.saveTemplate({ ...v.template, items: v.template.items.map((x, i) => (i === idx ? { ...x, ...rec.patch } : x)) }, from, `Рекомендация: ${rec.title} (${exerciseName(it.exerciseId)})`);
    toast('Шаблон обновлён со следующего дня');
  };
  return (
    <div className={`note ${rec.kind === 'ease' ? 'warn' : 'plain'} small`} style={{ margin: 0 }}>
      <div className="grow">
        <b>{rec.title}.</b> {rec.text}
        {rec.basedOn.length > 0 && <div className="muted small" style={{ marginTop: 4 }}>По данным: {rec.basedOn.map((b) => `${fmtDayMonth(b.date)} — ${b.summary}`).join('; ')}</div>}
        {rec.patch && <div><button className="btn small" style={{ marginTop: 6 }} onClick={apply}>Применить со следующей тренировки…</button></div>}
      </div>
    </div>
  );
}
