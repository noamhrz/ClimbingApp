'use client'

// Under the wellness charts: the last 10 notes written in the daily form, with their dates
// (and that day's energy / pain, so a note reads in context). Not tied to the time-range filter.

import { useEffect, useState } from 'react'
import { supabase } from '@/lib/supabaseClient'
import { LuMessageSquare } from 'react-icons/lu'

interface Note { Date: string; Comments: string; VitalityLevel: number | null; PainLevel: number | null; PainArea: string | null; SleepHours: number | null }

const ENERGY = ['😴', '🐢', '💪', '🔥']
const PAIN = ['🟢', '🟡', '🟠', '🔴']
const HE_DAYS = ['א׳', 'ב׳', 'ג׳', 'ד׳', 'ה׳', 'ו׳', 'ש׳']
const fmt = (d: string) => {
  const [y, m, day] = d.split('-').map(Number)
  const wd = new Date(Date.UTC(y, m - 1, day)).getUTCDay()
  return `יום ${HE_DAYS[wd]} ${day}/${m}`
}

export default function WellnessNotes({ email }: { email: string }) {
  const [notes, setNotes] = useState<Note[] | null>(null)

  useEffect(() => {
    let cancelled = false
    supabase
      .from('WellnessLog')
      .select('Date, Comments, VitalityLevel, PainLevel, PainArea, SleepHours')
      .eq('Email', email)
      .not('Comments', 'is', null)
      .neq('Comments', '')
      .order('Date', { ascending: false })
      .limit(10)
      .then(({ data }) => { if (!cancelled) setNotes((data ?? []).filter(n => n.Comments?.trim()) as Note[]) })
    return () => { cancelled = true }
  }, [email])

  return (
    <div className="mt-6">
      <p className="text-sm font-medium text-fg-3 mb-2 text-right flex items-center gap-1.5">
        <LuMessageSquare aria-hidden className="w-4 h-4" />הערות אחרונות
      </p>
      {notes === null ? (
        <p className="text-sm text-muted">טוען…</p>
      ) : notes.length === 0 ? (
        <p className="text-sm text-muted">עוד לא נכתבו הערות בטופס היומי.</p>
      ) : (
        <ul className="flex flex-col divide-y divide-line border border-line rounded-xl bg-raised">
          {notes.map((n, i) => (
            <li key={`${n.Date}-${i}`} className="px-3 py-2.5 flex flex-col gap-1">
              <div className="flex items-center gap-2 text-xs text-muted tabular-nums">
                <span className="font-bold text-fg-2">{fmt(n.Date)}</span>
                {n.VitalityLevel != null && <span title="אנרגיה">{ENERGY[n.VitalityLevel]}</span>}
                {n.PainLevel != null && n.PainLevel > 0 && <span title="כאב">{PAIN[n.PainLevel]}{n.PainArea ? ` ${n.PainArea}` : ''}</span>}
                {n.SleepHours != null && <span>· {n.SleepHours} ש׳ שינה</span>}
              </div>
              <p className="text-sm text-fg leading-relaxed whitespace-pre-wrap break-words">{n.Comments}</p>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
