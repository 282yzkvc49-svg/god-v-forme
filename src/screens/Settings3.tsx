// Версия 3.0: настройки напоминаний (вес, талия, замеры, фотосессия, самочувствие), инвентаря, профиля и прогрессии.
import { useState } from 'react';
import { useApp } from '../state/store';
import * as A from '../state/actions';
import { EQUIPMENT_LABELS, MUSCLE_GROUPS, MUSCLE_LABELS, type Reminders } from '../state/types';
import { equipmentOf } from '../domain/exercises';
import { priorityOf, progressionOf, recoveryOf, remindersOf } from '../domain/settings3';
import { Switch, toast } from '../ui/kit';

const WD = ['пн', 'вт', 'ср', 'чт', 'пт', 'сб', 'вс'];
const DAYS = Array.from({ length: 28 }, (_, i) => i + 1);

export function RemindersGroup() {
  const data = useApp();
  const r = remindersOf(data.settings);
  const set = (patch: Partial<Reminders>) => A.updateSettings({ reminders: { ...r, ...patch } });
  return (
    <>
      <Switch checked={r.weigh.enabled} onChange={(v) => set({ weigh: { ...r.weigh, enabled: v } })} label="Взвешивание" hint="По умолчанию 3 раза в неделю: утром, натощак" />
      {r.weigh.enabled && (
        <div className="row" style={{ gap: 10, flexWrap: 'wrap' }}>
          <div className="seg" role="group" aria-label="Дни взвешивания">
            {[1, 2, 3, 4, 5, 6, 7].map((d) => <button key={d} type="button" aria-pressed={r.weigh.weekdays.includes(d)} onClick={() => {
              const next = r.weigh.weekdays.includes(d) ? r.weigh.weekdays.filter((x) => x !== d) : [...r.weigh.weekdays, d].sort();
              if (!next.length) return toast('Нужен хотя бы один день — или выключите напоминание');
              set({ weigh: { ...r.weigh, weekdays: next } });
            }}>{WD[d - 1]}</button>)}
          </div>
          <input className="input" type="time" style={{ width: 120 }} aria-label="Время взвешивания" value={r.weigh.time} onChange={(e) => e.target.value && set({ weigh: { ...r.weigh, time: e.target.value } })} />
        </div>
      )}
      <Switch checked={r.waist.enabled} onChange={(v) => set({ waist: { ...r.waist, enabled: v } })} label="Обхват талии" hint="Раз в неделю" />
      {r.waist.enabled && (
        <select className="input" aria-label="День замера талии" value={r.waist.weekday} onChange={(e) => set({ waist: { ...r.waist, weekday: +e.target.value } })}>
          {WD.map((w, i) => <option key={w} value={i + 1}>{w}</option>)}
        </select>
      )}
      <Switch checked={r.measure.enabled} onChange={(v) => set({ measure: { ...r.measure, enabled: v } })} label="Остальные замеры (шея, плечи, грудь, руки, ноги)" hint="Раз в месяц" />
      {r.measure.enabled && (
        <select className="input" aria-label="День месяца для замеров" value={r.measure.dayOfMonth} onChange={(e) => set({ measure: { ...r.measure, dayOfMonth: +e.target.value } })}>
          {DAYS.map((d) => <option key={d} value={d}>{d}-е число</option>)}
        </select>
      )}
      <Switch checked={r.photoSession.enabled} onChange={(v) => set({ photoSession: { ...r.photoSession, enabled: v } })} label="Фотосессия: спереди, сбоку, со спины" hint="Раз в месяц" />
      {r.photoSession.enabled && (
        <select className="input" aria-label="День месяца для фотосессии" value={r.photoSession.dayOfMonth} onChange={(e) => set({ photoSession: { ...r.photoSession, dayOfMonth: +e.target.value } })}>
          {DAYS.map((d) => <option key={d} value={d}>{d}-е число</option>)}
        </select>
      )}
      <Switch checked={r.wellbeing.enabled} onChange={(v) => set({ wellbeing: { enabled: v } })} label="Дневник самочувствия на экране «Сегодня»" hint="Необязательно" />
    </>
  );
}

export function EquipmentGroup() {
  const data = useApp();
  const eq = equipmentOf(data);
  const [kg, setKg] = useState('');
  const save = (patch: Partial<typeof eq>) => A.updateSettings({ equipment: { ...eq, ...patch } });
  const items = Array.from(new Set([...Object.keys(EQUIPMENT_LABELS), ...eq.items]));
  return (
    <>
      <div className="field">
        <span className="field-label">Гири, кг (приложение предлагает только эти веса)</span>
        <div className="chips">
          {eq.kettlebellsKg.map((k) => <button key={k} className="chip iron" onClick={() => { if (confirm(`Убрать гирю ${k} кг из списка?`)) save({ kettlebellsKg: eq.kettlebellsKg.filter((x) => x !== k) }); }}>{k} кг ✕</button>)}
          <input className="input" style={{ width: 80 }} inputMode="decimal" placeholder="кг" value={kg} onChange={(e) => setKg(e.target.value)} aria-label="Новая гиря, кг" />
          <button className="btn small" onClick={() => { const v = parseFloat(kg.replace(',', '.')); if (!(v > 0 && v <= 64)) return toast('Вес гири — от 1 до 64 кг'); if (!eq.kettlebellsKg.includes(v)) save({ kettlebellsKg: [...eq.kettlebellsKg, v].sort((a, b) => a - b) }); setKg(''); }}>Добавить</button>
        </div>
      </div>
      <div className="field">
        <span className="field-label">Прочий инвентарь</span>
        <div className="chips">
          {items.map((x) => <button key={x} className={`chip${eq.items.includes(x) ? ' iron' : ''}`} aria-pressed={eq.items.includes(x)} onClick={() => save({ items: eq.items.includes(x) ? eq.items.filter((y) => y !== x) : [...eq.items, x] })}>{EQUIPMENT_LABELS[x] ?? x}</button>)}
        </div>
        <p className="hint">Файл обновления плана проверяется по этому списку: упражнения и веса, которых у вас нет, не будут приняты.</p>
      </div>
    </>
  );
}

export function ProgressionGroup() {
  const data = useApp();
  const p = progressionOf(data.settings);
  const r = recoveryOf(data.settings);
  const prio = priorityOf(data.settings);
  const prof = data.settings.profile ?? {};
  const num = (v: string, lo: number, hi: number) => { const n = parseFloat(v.replace(',', '.')); return Number.isFinite(n) && n >= lo && n <= hi ? n : null; };
  return (
    <>
      <div className="row" style={{ gap: 12, flexWrap: 'wrap' }}>
        <label className="field" style={{ margin: 0 }}><span className="field-label">Возраст</span><input className="input" style={{ width: 80 }} inputMode="numeric" defaultValue={prof.age ?? ''} onBlur={(e) => A.updateSettings({ profile: { ...prof, age: num(e.target.value, 10, 100) } })} /></label>
        <label className="field" style={{ margin: 0 }}><span className="field-label">Рост, см</span><input className="input" style={{ width: 90 }} inputMode="numeric" defaultValue={prof.heightCm ?? ''} onBlur={(e) => A.updateSettings({ profile: { ...prof, heightCm: num(e.target.value, 100, 250) } })} /></label>
      </div>
      <div className="row" style={{ gap: 12, flexWrap: 'wrap' }}>
        <label className="field" style={{ margin: 0 }}><span className="field-label">Тренировок подряд «легко» до рекомендации</span>
          <select className="input" value={p.easyStreak} onChange={(e) => A.updateSettings({ progression: { ...p, easyStreak: +e.target.value } })}>{[1, 2, 3, 4].map((x) => <option key={x} value={x}>{x}</option>)}</select></label>
        <label className="field" style={{ margin: 0 }}><span className="field-label">Перерыв, после которого — адаптация, дней</span>
          <select className="input" value={p.breakDays} onChange={(e) => A.updateSettings({ progression: { ...p, breakDays: +e.target.value } })}>{[7, 10, 14, 21].map((x) => <option key={x} value={x}>{x}</option>)}</select></label>
        <label className="field" style={{ margin: 0 }}><span className="field-label">Адаптационная неделя: доля подходов</span>
          <select className="input" value={r.setsFactor} onChange={(e) => A.updateSettings({ recovery: { ...r, setsFactor: +e.target.value } })}>{[0.5, 0.6, 0.7, 0.8].map((x) => <option key={x} value={x}>{Math.round(x * 100)} %</option>)}</select></label>
      </div>
      <Switch checked={r.lighterKettlebell} onChange={(v) => A.updateSettings({ recovery: { ...r, lighterKettlebell: v } })} label="В адаптационную неделю — гиря на ступень легче" />
      <div className="field">
        <span className="field-label">Приоритетные группы мышц (★ в «Мышечном балансе»)</span>
        <div className="chips">{MUSCLE_GROUPS.map((g) => <button key={g} className={`chip${prio.includes(g) ? ' iron' : ''}`} aria-pressed={prio.includes(g)} onClick={() => A.updateSettings({ priorityMuscles: prio.includes(g) ? prio.filter((x) => x !== g) : [...prio, g] })}>{MUSCLE_LABELS[g]}</button>)}</div>
      </div>
      <p className="hint">Рекомендации меняют один параметр за раз и применяются только после вашего подтверждения. При боли повышения нет.</p>
    </>
  );
}
