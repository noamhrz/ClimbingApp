'use client'

// Progression levels of an exercise with a form check (e.g. ATG: elevated 15 cm → elevated 5 cm → floor).
// Shown in the exercise editor under the form-check template. Each level can have a target angle:
// the trainee reaches the level when the chosen angle gets to the value.

import { useEffect, useState } from 'react'
import { getTemplate } from '@/lib/form-check/templates'
import { getLevels, saveLevels, type LevelDraft } from '@/lib/form-check-api'
import { LuChevronDown, LuChevronUp, LuPlus, LuTrash2 } from 'react-icons/lu'

const empty = (): LevelDraft => ({ Name: '', TargetMetricKey: null, TargetValue: null, TargetDirection: 'max' })

export default function FormLevelsEditor({ exerciseId, templateKey }: { exerciseId: number; templateKey: string }) {
  const metrics = getTemplate(templateKey)?.metricKeys ?? []
  const [levels, setLevels] = useState<LevelDraft[] | null>(null)
  const [dirty, setDirty] = useState(false)
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState('')

  useEffect(() => {
    let cancelled = false
    getLevels(exerciseId)
      .then(l => { if (!cancelled) setLevels(l) })
      .catch(() => { if (!cancelled) { setLevels([]); setMsg('לא הצלחתי לטעון רמות. האם ה-SQL של בדיקת צורה הורץ?') } })
    return () => { cancelled = true }
  }, [exerciseId])

  const edit = (i: number, patch: Partial<LevelDraft>) => {
    setLevels(ls => ls && ls.map((l, j) => (j === i ? { ...l, ...patch } : l))); setDirty(true); setMsg('')
  }
  const move = (i: number, d: -1 | 1) => {
    setLevels(ls => {
      if (!ls || i + d < 0 || i + d >= ls.length) return ls
      const n = [...ls]; [n[i], n[i + d]] = [n[i + d], n[i]]; return n
    }); setDirty(true)
  }

  async function save() {
    if (!levels) return
    if (levels.some(l => !l.Name.trim())) { setMsg('לכל רמה צריך שם'); return }
    setBusy(true); setMsg('')
    try { setLevels(await saveLevels(exerciseId, levels)); setDirty(false); setMsg('הרמות נשמרו') }
    catch (e) { setMsg(e instanceof Error ? `השמירה נכשלה: ${e.message}` : 'השמירה נכשלה') }
    finally { setBusy(false) }
  }

  if (!levels) return <p className="text-xs text-fg-3 mt-3">טוען רמות…</p>

  return (
    <div className="mt-3 border-t border-accent/30 pt-3">
      <p className="text-sm font-medium text-fg">רמות פרוגרשן</p>
      <p className="text-xs text-fg-3 mt-0.5">מהקלה לקשה. המתאמן בוחר רמה כשהוא מעלה צילום, והיעד מסמן מתי אפשר לעלות רמה.</p>

      <ol className="space-y-2 mt-2">
        {levels.map((l, i) => (
          <li key={l.LevelID ?? `new-${i}`} className="bg-surface border border-line rounded-lg p-2.5">
            <div className="flex items-center gap-2">
              <span className="text-xs text-muted w-5 text-center">{i + 1}</span>
              <input value={l.Name} onChange={e => edit(i, { Name: e.target.value })} placeholder="שם הרמה, למשל: מוגבה 15 ס״מ"
                aria-label={`שם רמה ${i + 1}`} className="flex-1 min-w-0 border border-line rounded-lg px-2.5 py-2 text-base bg-raised text-fg" />
              <button type="button" onClick={() => move(i, -1)} disabled={i === 0} aria-label="להזיז למעלה" className="w-9 h-9 grid place-items-center rounded-lg border border-line text-fg-3 disabled:opacity-30"><LuChevronUp aria-hidden /></button>
              <button type="button" onClick={() => move(i, 1)} disabled={i === levels.length - 1} aria-label="להזיז למטה" className="w-9 h-9 grid place-items-center rounded-lg border border-line text-fg-3 disabled:opacity-30"><LuChevronDown aria-hidden /></button>
              <button type="button" onClick={() => { setLevels(ls => ls && ls.filter((_, j) => j !== i)); setDirty(true) }} aria-label={`מחיקת רמה ${i + 1}`} className="w-9 h-9 grid place-items-center rounded-lg border border-line text-danger"><LuTrash2 aria-hidden /></button>
            </div>
            {metrics.length > 0 && (
              <div className="flex flex-wrap items-center gap-2 mt-2 ps-7 text-sm text-fg-3">
                <span>יעד:</span>
                <select value={l.TargetMetricKey ?? ''} onChange={e => edit(i, { TargetMetricKey: e.target.value || null })}
                  aria-label={`זווית היעד של רמה ${i + 1}`} className="border border-line rounded-lg px-2 py-1.5 text-base bg-raised text-fg">
                  <option value="">ללא</option>
                  {metrics.map(m => <option key={m.key} value={m.key}>{m.label}</option>)}
                </select>
                {l.TargetMetricKey && (
                  <>
                    <select value={l.TargetDirection} onChange={e => edit(i, { TargetDirection: e.target.value as 'max' | 'min' })}
                      aria-label="כיוון היעד" className="border border-line rounded-lg px-2 py-1.5 text-base bg-raised text-fg">
                      <option value="max">לפחות</option>
                      <option value="min">לכל היותר</option>
                    </select>
                    <input type="number" inputMode="numeric" value={l.TargetValue ?? ''} onChange={e => edit(i, { TargetValue: e.target.value === '' ? null : Number(e.target.value) })}
                      aria-label="ערך היעד במעלות" className="w-20 border border-line rounded-lg px-2 py-1.5 text-base bg-raised text-fg" />
                    <span>°</span>
                  </>
                )}
              </div>
            )}
          </li>
        ))}
      </ol>

      <div className="flex flex-wrap gap-2 mt-2">
        <button type="button" onClick={() => { setLevels(ls => [...(ls ?? []), empty()]); setDirty(true) }}
          className="min-h-10 px-3 rounded-lg border border-dashed border-line-strong text-fg-3 text-sm flex items-center gap-1.5"><LuPlus aria-hidden />רמה</button>
        {dirty && (
          <button type="button" onClick={save} disabled={busy} className="min-h-10 px-4 rounded-lg bg-accent text-on-accent text-sm font-semibold disabled:opacity-50">
            {busy ? 'שומר…' : 'שמירת רמות'}
          </button>
        )}
      </div>
      {dirty && levels.length < 1 && <p className="text-xs text-fg-3 mt-1">שמירה בלי רמות מוחקת את כל הרמות של התרגיל.</p>}
      {msg && <p className="text-xs text-fg-2 mt-1" role="status">{msg}</p>}
    </div>
  )
}
