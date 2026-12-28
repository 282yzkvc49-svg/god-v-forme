// Версия 3.0: просмотр и применение plan_update.json 2.0.0 — целиком, после подтверждения; отмена последнего импорта.
import { useState } from 'react';
import { commit, getData } from '../state/store';
import { go } from '../app/router';
import { nowStamp, uid } from '../lib/util';
import { fmtFull, type ISODate } from '../lib/dates';
import { buildOpsV2, rollbackOpsV2, type ParseResultV2 } from '../domain/planUpdateV2';
import { CHANGE_TYPE_LABELS_V2 } from '../domain/planSchema';
import { Note, toast } from '../ui/kit';
import { PiCheck, PiWarning, PiArrowCounterClockwise } from '../ui/icons';

export function ImportV2Errors({ errors }: { errors: { path: string; message: string }[] }) {
  return (
    <div className="card" style={{ borderLeft: '5px solid var(--danger)' }}>
      <h3><PiWarning style={{ display: 'inline', verticalAlign: '-4px', color: 'var(--danger)' }} /> Файл не принят — ничего не изменено</h3>
      <p className="small mt0">Файл версии 2.0.0 применяется только целиком. Исправьте ошибки и загрузите файл заново.</p>
      <ul className="tech-list small">{errors.slice(0, 40).map((e, i) => <li key={i}><code>{e.path}</code>: {e.message}</li>)}</ul>
      {errors.length > 40 && <p className="hint">И ещё {errors.length - 40} ошибок.</p>}
      <p className="hint">Покажите этот список ChatGPT: формат описан в instructions_for_chatgpt.md и plan_update_schema.json из архива отчёта.</p>
    </div>
  );
}

export function ImportV2Preview({ parsed, fileName, today, onDone }: { parsed: Extract<ParseResultV2, { ok: true }>; fileName: string; today: ISODate; onDone: () => void }) {
  const [risk, setRisk] = useState(false);
  const [busy, setBusy] = useState(false);
  const needRisk = parsed.dangers.length > 0;
  const apply = async () => {
    if (parsed.duplicateOf) return;
    if (needRisk && !risk) { toast('Подтвердите изменения, отмеченные красным'); return; }
    setBusy(true);
    try {
      const { ops } = buildOpsV2(getData(), parsed, fileName || 'plan_update.json', today, nowStamp(), uid('patch'), { appVersion: __APP_VERSION__ });
      await commit(ops);
      toast('Обновление применено. Резервная копия сохранена, последний импорт можно отменить.');
      onDone();
      go('/analysis', { tab: 'history' }, true);
    } catch (e: any) { toast(e?.message || 'Не удалось применить'); } finally { setBusy(false); }
  };
  return (
    <div className="card">
      <div className="card-head"><h2>Было → Станет</h2><span className="chip">{fileName}</span><span className="chip iron">схема {parsed.schemaVersion}</span></div>
      <p className="mt0"><b>{parsed.title}</b></p>
      {parsed.summary && <p className="small muted">{parsed.summary}</p>}
      {parsed.duplicateOf && <Note kind="ok">Этот файл уже применён {new Date(parsed.duplicateOf.importedAt).toLocaleString('ru-RU')}. Повторно применять нечего — дублей не будет.</Note>}
      <p className="small">Изменений: {parsed.changes.length}. Применяются все вместе; прошлые тренировки, подходы, вес, замеры, фото и отметки не меняются.</p>
      <div className="diff" style={{ marginTop: 10 }}>
        {parsed.changes.map((c) => (
          <div key={c.key} className={`diff-change${c.danger ? ' danger' : ''}`}>
            <span className="chip" style={{ marginRight: 6 }}>{CHANGE_TYPE_LABELS_V2[c.type]}</span>
            <b>{c.title}</b>
            {c.effectiveFrom && <span className="muted small"> с {fmtFull(c.effectiveFrom)}</span>}
            {c.reason && <span className="small" style={{ display: 'block', marginTop: 4 }}>Почему: {c.reason}</span>}
            {c.lines.length > 0 && (
              <div style={{ marginTop: 8 }}>
                {c.lines.slice(0, 80).map((l, i) => (
                  <div key={i} className={`diff-line${l.danger ? ' danger' : ''}`}><span className="lab">{l.label}</span><span className="was">{l.before}</span><span className="arr">→</span><span className="now">{l.after}</span></div>
                ))}
                {c.lines.length > 80 && <p className="hint">И ещё {c.lines.length - 80} строк.</p>}
              </div>
            )}
            {c.warnings.map((w, i) => <p key={i} className="small" style={{ color: c.danger ? 'var(--danger)' : 'var(--ink-3)', margin: '6px 0 0' }}>{w}</p>)}
          </div>
        ))}
      </div>
      {needRisk && !parsed.duplicateOf && (
        <div className="note danger" style={{ marginTop: 12 }}>
          <PiWarning />
          <div className="grow">
            <b>Требует отдельного подтверждения:</b>
            <ul className="tech-list small">{parsed.dangers.map((d, i) => <li key={i}>{d}</li>)}</ul>
            <label className="row nowrap" style={{ fontWeight: 600 }}>
              <input type="checkbox" checked={risk} onChange={(e) => setRisk(e.target.checked)} style={{ width: 22, height: 22, flex: 'none' }} />
              Понимаю и применяю осознанно: при боли или нарушении техники вернусь к прежней нагрузке.
            </label>
          </div>
        </div>
      )}
      <div className="btn-row" style={{ marginTop: 14 }}>
        <button className="btn primary" disabled={busy || !!parsed.duplicateOf || (needRisk && !risk)} onClick={apply}><PiCheck /> Применить всё</button>
        <button className="btn" onClick={() => { onDone(); toast('Обновление отклонено, ничего не изменено'); }}>Отклонить</button>
      </div>
      <p className="hint">Перед применением сохраняется полная резервная копия данных (без самих фото — импорт их не трогает). Последний импорт можно отменить.</p>
    </div>
  );
}

export function RollbackV2Button({ id, today }: { id: string; today: ISODate }) {
  return (
    <button className="btn" onClick={async () => {
      if (!confirm('Отменить это обновление? План, шаблоны, программы, рецепты и затронутые настройки вернутся к состоянию до импорта. Тренировки, вес, замеры, фото и отметки не изменятся.')) return;
      try { await commit(rollbackOpsV2(getData(), id, today, nowStamp())); toast('Обновление отменено'); }
      catch (e: any) { toast(e?.message || 'Не удалось отменить'); }
    }}><PiArrowCounterClockwise /> Отменить импорт</button>
  );
}
