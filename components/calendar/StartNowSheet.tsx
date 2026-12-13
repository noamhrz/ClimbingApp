'use client'

// "Start a workout now" on a day with nothing scheduled: the trainee's assigned workouts
// (key workouts first) and a free session. Picking one opens it right away; saving it puts it
// on today's calendar, as a workout opened from the workouts page does.

import { useEffect, useState } from 'react'
import Link from 'next/link'
import { supabase } from '@/lib/supabaseClient'
import { LuPlay, LuSearch, LuStar, LuX, LuSparkles } from 'react-icons/lu'

interface W { WorkoutID: number; Name: string; Category: string | null; IsKeyWorkout: boolean }

export default function StartNowSheet({ email, viewAs, onClose }: {
  email: string
  /** a coach starting a trainee's workout: the workout page gets ?email= */
  viewAs?: string
  onClose: () => void
}) {
  const [list, setList] = useState<W[] | null>(null)
  const [q, setQ] = useState('')

  useEffect(() => {
    let cancelled = false
    ;(async () => {
      const { data: mine } = await supabase.from('WorkoutsForUser').select('WorkoutID, IsKeyWorkout').eq('Email', email)
      const ids = (mine ?? []).map(m => m.WorkoutID)
      if (!ids.length) { if (!cancelled) setList([]); return }
      const { data: ws } = await supabase.from('Workouts').select('WorkoutID, Name, Category').in('WorkoutID', ids)
      const key = new Set((mine ?? []).filter(m => m.IsKeyWorkout).map(m => m.WorkoutID))
      const rows = (ws ?? []).map(w => ({ ...w, IsKeyWorkout: key.has(w.WorkoutID) }) as W)
        .sort((a, b) => Number(b.IsKeyWorkout) - Number(a.IsKeyWorkout) || a.Name.localeCompare(b.Name, 'he'))
      if (!cancelled) setList(rows)
    })()
    return () => { cancelled = true }
  }, [email])

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose() }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])

  const shown = (list ?? []).filter(w => !q.trim() || w.Name.includes(q.trim()) || (w.Category ?? '').includes(q.trim()))
  const href = (id: number) => `/workout/${id}${viewAs ? `?email=${encodeURIComponent(viewAs)}` : ''}`

  return (
    <div className="fixed inset-0 z-[80] flex items-end md:items-center justify-center bg-black/60" onClick={onClose} data-flow>
      <div
        role="dialog"
        aria-modal="true"
        aria-label="התחלת אימון עכשיו"
        dir="rtl"
        data-flow
        onClick={e => e.stopPropagation()}
        className="w-full md:max-w-lg max-h-[85vh] flex flex-col bg-bg border border-line rounded-t-3xl md:rounded-3xl"
        style={{ paddingBottom: 'env(safe-area-inset-bottom)' }}
      >
        <div className="flex items-center justify-between gap-3 px-4 pt-4 pb-2">
          <h2 className="text-xl font-extrabold">איזה אימון עושים עכשיו?</h2>
          <button type="button" aria-label="סגירה" onClick={onClose} className="w-11 h-11 rounded-full grid place-items-center hover:bg-raised">
            <LuX aria-hidden className="w-5 h-5" />
          </button>
        </div>
        <div className="px-4 pb-2">
          <label className="flex items-center gap-2 h-11 px-3 rounded-xl border border-line-strong bg-surface">
            <LuSearch aria-hidden className="w-4 h-4 text-muted" />
            <input value={q} onChange={e => setQ(e.target.value)} placeholder="חיפוש אימון" aria-label="חיפוש אימון" className="flex-1 bg-transparent outline-none text-fg" />
          </label>
        </div>
        <div className="flex-1 overflow-y-auto px-4 pb-4 flex flex-col gap-2">
          {!viewAs && (
            <Link href="/workouts/free" className="flex items-center gap-3 min-h-14 px-3 rounded-2xl border border-dashed border-free/60 bg-free/10 text-free font-bold">
              <LuSparkles aria-hidden className="w-5 h-5 shrink-0" />
              <span className="flex-1">סשן חופשי: בוחרים תרגילים</span>
            </Link>
          )}
          {list === null && <p className="text-muted text-center py-6">טוען…</p>}
          {list && !list.length && <p className="text-muted text-center py-6">אין אימונים משויכים עדיין.</p>}
          {shown.map(w => (
            <Link key={w.WorkoutID} href={href(w.WorkoutID)} className="flex items-center gap-3 min-h-14 px-3 rounded-2xl border border-line bg-surface hover:bg-raised">
              <span className="w-9 h-9 shrink-0 rounded-full bg-accent text-on-accent grid place-items-center">
                <LuPlay aria-hidden className="w-4 h-4" />
              </span>
              <span className="flex-1 min-w-0">
                <span className="block font-bold truncate">{w.Name}</span>
                {w.Category && <span className="block text-xs text-muted truncate">{w.Category}</span>}
              </span>
              {w.IsKeyWorkout && <LuStar aria-label="אימון מפתח" className="w-4 h-4 text-warning fill-warning shrink-0" />}
            </Link>
          ))}
        </div>
      </div>
    </div>
  )
}
