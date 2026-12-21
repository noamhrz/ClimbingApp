'use client'

// Under the wellness notes: the last 10 notes written on workouts (Calendar.ClimberNotes, the
// summary's "how was the workout?") and on exercises (ExerciseLogs.Notes), newest first, each
// with its date and what it is about. Only the last two months, so old notes don't pile up;
// not tied to the time-range filter.

import { useEffect, useState } from 'react'
import { supabase } from '@/lib/supabaseClient'
import { ilDateOfTimestamp } from '@/lib/reports/dates'
import { LuDumbbell, LuNotebookPen } from 'react-icons/lu'

interface Item { date: string; sortKey: string; kind: 'workout' | 'exercise'; title: string; sub?: string; text: string }

const HE_DAYS = ['א׳', 'ב׳', 'ג׳', 'ד׳', 'ה׳', 'ו׳', 'ש׳']
const fmt = (d: string) => {
  const [y, m, day] = d.split('-').map(Number)
  return `יום ${HE_DAYS[new Date(Date.UTC(y, m - 1, day)).getUTCDay()]} ${day}/${m}`
}

export default function TrainingNotes({ email }: { email: string }) {
  const [items, setItems] = useState<Item[] | null>(null)

  useEffect(() => {
    let cancelled = false
    ;(async () => {
      const from = new Date(); from.setMonth(from.getMonth() - 2)
      const since = from.toISOString().slice(0, 10)
      const [{ data: cal }, { data: logs }] = await Promise.all([
        supabase.from('Calendar').select('CalendarID, WorkoutID, StartTime, ClimberNotes')
          .eq('Email', email).gte('StartTime', since).not('ClimberNotes', 'is', null).neq('ClimberNotes', '')
          .order('StartTime', { ascending: false }).limit(10),
        supabase.from('ExerciseLogs').select('CalendarID, WorkoutID, ExerciseID, SetNumber, Notes, CreatedAt')
          .eq('Email', email).gte('CreatedAt', since).not('Notes', 'is', null).neq('Notes', '')
          .order('CreatedAt', { ascending: false, nullsFirst: false }).limit(10),
      ])
      const workoutIds = [...new Set([...(cal ?? []).map(c => c.WorkoutID), ...(logs ?? []).map(l => l.WorkoutID)].filter(Boolean))]
      const exerciseIds = [...new Set((logs ?? []).map(l => l.ExerciseID).filter(Boolean))]
      // the date of an exercise note is its workout's date when known
      const logCalIds = [...new Set((logs ?? []).map(l => l.CalendarID).filter(Boolean))]
      const [{ data: ws }, { data: exs }, { data: logCal }] = await Promise.all([
        workoutIds.length ? supabase.from('Workouts').select('WorkoutID, Name').in('WorkoutID', workoutIds) : Promise.resolve({ data: [] }),
        exerciseIds.length ? supabase.from('Exercises').select('ExerciseID, Name').in('ExerciseID', exerciseIds) : Promise.resolve({ data: [] }),
        logCalIds.length ? supabase.from('Calendar').select('CalendarID, StartTime').in('CalendarID', logCalIds) : Promise.resolve({ data: [] }),
      ])
      const wName = new Map((ws ?? []).map(w => [w.WorkoutID, w.Name as string]))
      const eName = new Map((exs ?? []).map(e => [e.ExerciseID, e.Name as string]))
      const calStart = new Map((logCal ?? []).map(c => [c.CalendarID, c.StartTime as string]))

      const list: Item[] = [
        ...(cal ?? []).filter(c => c.ClimberNotes?.trim()).map(c => ({
          date: ilDateOfTimestamp(c.StartTime), sortKey: c.StartTime, kind: 'workout' as const,
          title: wName.get(c.WorkoutID) ?? 'אימון', text: c.ClimberNotes as string,
        })),
        ...(logs ?? []).filter(l => l.Notes?.trim()).map(l => {
          const ts = (l.CalendarID && calStart.get(l.CalendarID)) || l.CreatedAt || ''
          return {
            date: ts ? ilDateOfTimestamp(ts) : '', sortKey: ts, kind: 'exercise' as const,
            title: eName.get(l.ExerciseID) ?? 'תרגיל',
            sub: [wName.get(l.WorkoutID), l.SetNumber ? `סט ${l.SetNumber}` : ''].filter(Boolean).join(' · '),
            text: l.Notes as string,
          }
        }),
      ].sort((a, b) => b.sortKey.localeCompare(a.sortKey)).slice(0, 10)
      if (!cancelled) setItems(list)
    })()
    return () => { cancelled = true }
  }, [email])

  return (
    <div className="mt-6">
      <p className="text-sm font-medium text-fg-3 mb-2 text-right flex items-center gap-1.5">
        <LuNotebookPen aria-hidden className="w-4 h-4" />הערות על אימונים ותרגילים
        <span className="text-xs text-muted font-normal">· חודשיים אחרונים</span>
      </p>
      {items === null ? (
        <p className="text-sm text-muted">טוען…</p>
      ) : items.length === 0 ? (
        <p className="text-sm text-muted">אין הערות על אימונים או תרגילים בחודשיים האחרונים.</p>
      ) : (
        <ul className="flex flex-col divide-y divide-line border border-line rounded-xl bg-raised">
          {items.map((n, i) => (
            <li key={i} className="px-3 py-2.5 flex flex-col gap-1">
              <div className="flex items-center gap-2 text-xs text-muted flex-wrap">
                {n.date && <span className="font-bold text-fg-2 tabular-nums">{fmt(n.date)}</span>}
                <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full font-semibold ${n.kind === 'workout' ? 'bg-accent/15 text-accent' : 'bg-info/15 text-info'}`}>
                  {n.kind === 'workout' ? <LuNotebookPen aria-hidden className="w-3 h-3" /> : <LuDumbbell aria-hidden className="w-3 h-3" />}
                  {n.title}
                </span>
                {n.sub && <span>{n.sub}</span>}
              </div>
              <p className="text-sm text-fg leading-relaxed whitespace-pre-wrap break-words">{n.text}</p>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
