'use client'

// Progression levels of an exercise with a form check (e.g. ATG: elevated 15 cm → elevated 5 cm → floor).
// Shown in the exercise editor under the form-check template. Levels are defined one at a time:
// fill in the level, "הבא" saves it and opens the next one, "סיימתי" saves it and closes.
// Each level can have a target angle: the trainee reaches the level when the angle gets to the value.

import { useEffect, useState } from 'react'
import { getTemplate } from '@/lib/form-check/templates'
import { getLevels, saveLevels, type LevelDraft } from '@/lib/form-check-api'
import { LuChevronDown, LuChevronUp, LuPencil, LuPlus, LuTrash2 } from 'react-icons/lu'

export default function FormLevelsEditor({ exerciseId, templateKey }: { exerciseId: number; templateKey: string }) {
  const metrics = getTemplate(templateKey)?.metricKeys ?? []
  const blank = (): LevelDraft => ({ Name: '', TargetMetricKey: metrics[0]?.key ?? null, TargetValue: null, TargetDirection: 'max' })

  const [levels, setLevels] = useState<LevelDraft[] | null>(null)
  const [editing, setEditing] = useState<number | null>(null)   // index being edited; levels.length = a new one
  const [draft, setDraft] = useState<LevelDraft>(blank)
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState('')

  useEffect(() => {
    let cancelled = false
    getLevels(exerciseId)
      .then(l => {
        if (cancelled) return
        setLevels(l)
        if (!l.length) setEditing(0)   // no levels yet: open the first one straight away
      })
      .catch(() => { if (!cancelled) { setLevels([]); setMsg('לא הצלחתי לטעון רמות. האם ה-SQL של בדיקת צורה הורץ?') } })
    return () => { cancelled = true }
  }, [exerciseId])

  const label = (k: string | null) => metrics.find(m => m.key === k)?.label ?? ''
  const summary = (l: LevelDraft) =>
    l.TargetMetricKey && l.TargetValue != null ? `${label(l.TargetMetricKey)}: ${l.TargetDirection === 'max' ? 'לפחות' : 'עד'} ${l.TargetValue}°` : 'בלי יעד'

  async function persist(next: LevelDraft[]) {
    setBusy(true); setMsg('')
    try { const saved = await saveLevels(exerciseId, next); setLevels(saved); return saved }
    catch (e) { setMsg(e instanceof Error ? `השמירה נכשלה: ${e.message}` : 'השמירה נכשלה'); return null }
    finally { setBusy(false) }
  }

  async function commit(then: 'next' | 'done') {
    if (!levels || editing === null) return
    const filled = draft.Name.trim() !== ''
    if (!filled && then === 'next') { setMsg('לרמה צריך שם'); return }
    let saved: LevelDraft[] | null = levels
    if (filled) {
      const clean = { ...draft, TargetValue: draft.TargetMetricKey ? draft.TargetValue : null }
      const next = editing < levels.length ? levels.map((l, i) => (i === editing ? { ...l, ...clean } : l)) : [...levels, clean]
      saved = await persist(next)
      if (!saved) return
    }
    if (then === 'next') { setEditing(saved.length); setDraft(blank()) }
    else { setEditing(null); setDraft(blank()) }
  }

  const open = (i: number) => { if (!levels) return; setEditing(i); setDraft(i < levels.length ? { ...levels[i] } : blank()); setMsg('') }

  if (!levels) return <p className="text-xs text-fg-3 mt-3">טוען רמות…</p>
  const isNew = editing !== null && editing >= levels.length

  return (
    <div className="mt-3 border-t border-accent/30 pt-3">
      <p className="text-sm font-medium text-fg">רמות פרוגרשן</p>
      <p className="text-xs text-fg-3 mt-0.5">מהקלה לקשה. מגדירים רמה אחת בכל פעם.</p>

      {levels.length > 0 && (
        <ol className="mt-2 divide-y divide-line border border-line rounded-lg bg-surface">
          {levels.map((l, i) => (
            <li key={l.LevelID ?? i} className={`flex items-center gap-2 px-2.5 py-2 ${editing === i ? 'bg-raised' : ''}`}>
              <span className="w-6 h-6 grid place-items-center rounded-full bg-accent/15 text-accent text-xs font-bold shrink-0">{i + 1}</span>
              <button type="button" onClick={() => open(i)} className="flex-1 min-w-0 text-start">
                <span className="block text-sm text-fg truncate">{l.Name}</span>
                <span className="block text-xs text-fg-3">{summary(l)}</span>
              </button>
              <button type="button" onClick={() => open(i)} aria-label={`עריכת ${l.Name}`} className="w-9 h-9 grid place-items-center rounded-lg text-fg-3"><LuPencil aria-hidden /></button>
              <button type="button" disabled={busy || i === 0} aria-label="להזיז למעלה"
                onClick={() => { const n = [...levels]; [n[i - 1], n[i]] = [n[i], n[i - 1]]; setEditing(null); persist(n) }}
                className="w-9 h-9 grid place-items-center rounded-lg text-fg-3 disabled:opacity-30"><LuChevronUp aria-hidden /></button>
              <button type="button" disabled={busy || i === levels.length - 1} aria-label="להזיז למטה"
                onClick={() => { const n = [...levels]; [n[i + 1], n[i]] = [n[i], n[i + 1]]; setEditing(null); persist(n) }}
                className="w-9 h-9 grid place-items-center rounded-lg text-fg-3 disabled:opacity-30"><LuChevronDown aria-hidden /></button>
            </li>
          ))}
        </ol>
      )}

      {editing !== null ? (
        <div className="mt-2 border border-accent/50 rounded-lg p-3 bg-surface">
          <p className="text-sm font-semibold text-accent">{isNew ? `רמה ${levels.length + 1}` : `עריכת רמה ${editing + 1}`}</p>
          <label className="block text-xs text-fg-3 mt-2" htmlFor="level-name">שם הרמה</label>
          <input id="level-name" autoFocus value={draft.Name} onChange={e => { setDraft(d => ({ ...d, Name: e.target.value })); setMsg('') }}
            placeholder={levels.length ? 'למשל: מוגבה 5 ס״מ' : 'למשל: מוגבה 15 ס״מ'}
            onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); commit('next') } }}
            className="w-full mt-1 border border-line rounded-lg px-3 py-2 text-base bg-raised text-fg" />

          {metrics.length > 0 && (
            <>
              <p className="text-xs text-fg-3 mt-3">יעד למעבר לרמה הבאה (לא חובה)</p>
              <div className="flex flex-wrap items-center gap-2 mt-1">
                <select value={draft.TargetMetricKey ?? ''} onChange={e => setDraft(d => ({ ...d, TargetMetricKey: e.target.value || null }))}
                  aria-label="זווית היעד" className="border border-line rounded-lg px-2 py-2 text-base bg-raised text-fg">
                  <option value="">בלי יעד</option>
                  {metrics.map(m => <option key={m.key} value={m.key}>{m.label}</option>)}
                </select>
                {draft.TargetMetricKey && (
                  <>
                    <select value={draft.TargetDirection} onChange={e => setDraft(d => ({ ...d, TargetDirection: e.target.value as 'max' | 'min' }))}
                      aria-label="כיוון היעד" className="border border-line rounded-lg px-2 py-2 text-base bg-raised text-fg">
                      <option value="max">לפחות</option>
                      <option value="min">לכל היותר</option>
                    </select>
                    <span className="flex items-center gap-1">
                      <input type="number" inputMode="numeric" value={draft.TargetValue ?? ''} aria-label="ערך היעד במעלות"
                        onChange={e => setDraft(d => ({ ...d, TargetValue: e.target.value === '' ? null : Number(e.target.value) }))}
                        className="w-20 border border-line rounded-lg px-2 py-2 text-base bg-raised text-fg" />°
                    </span>
                  </>
                )}
              </div>
            </>
          )}

          <div className="flex flex-wrap gap-2 mt-3">
            <button type="button" onClick={() => commit('next')} disabled={busy}
              className="min-h-11 px-4 rounded-lg bg-accent text-on-accent text-sm font-semibold disabled:opacity-50">
              {busy ? 'שומר…' : isNew ? 'הבא: רמה נוספת' : 'שמירה והוספת רמה'}
            </button>
            <button type="button" onClick={() => commit('done')} disabled={busy}
              className="min-h-11 px-4 rounded-lg border border-line text-fg-2 text-sm font-semibold disabled:opacity-50">סיימתי</button>
            {!isNew && (
              <button type="button" disabled={busy} aria-label={`מחיקת רמה ${editing + 1}`}
                onClick={() => { const n = levels.filter((_, i) => i !== editing); setEditing(null); persist(n) }}
                className="min-h-11 px-3 rounded-lg text-danger text-sm flex items-center gap-1.5 ms-auto"><LuTrash2 aria-hidden />מחיקה</button>
            )}
          </div>
        </div>
      ) : (
        <button type="button" onClick={() => open(levels.length)}
          className="mt-2 min-h-11 px-3 rounded-lg border border-dashed border-line-strong text-fg-3 text-sm flex items-center gap-1.5"><LuPlus aria-hidden />הוספת רמה</button>
      )}
      {msg && <p className="text-xs text-fg-2 mt-1" role="status">{msg}</p>}
    </div>
  )
}
