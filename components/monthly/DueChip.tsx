'use client'

import { LuCalendarClock } from 'react-icons/lu'
import { ilDate } from '@/lib/reports/dates'

// ── Deadline chip: "עד 10/12"; red when overdue, amber in the last 3 days; the coach can change it ──
export default function DueChip({ due, done, editable, onChange }: { due: string | null; done: boolean; editable: boolean; onChange: (d: string | null) => void }) {
  if (!due && !editable) return null
  const today = ilDate()
  const days = due ? Math.round((Date.parse(due) - Date.parse(today)) / 86400000) : null
  const tone = !due || done ? 'bg-raised text-muted border-line'
    : days! < 0 ? 'bg-danger/15 text-danger border-danger/40'
    : days! <= 3 ? 'bg-warning/15 text-warning border-warning/40'
    : 'bg-raised text-fg-2 border-line'
  const label = !due ? 'דדליין' : `${days! < 0 && !done ? 'עבר · ' : 'עד '}${Number(due.slice(8, 10))}/${Number(due.slice(5, 7))}`
  const chip = (
    <span className={`inline-flex items-center gap-1 h-7 px-2 rounded-full border text-xs font-semibold tabular-nums whitespace-nowrap ${tone}`}>
      <LuCalendarClock aria-hidden className="w-3.5 h-3.5" />{label}
    </span>
  )
  if (!editable) return chip
  return (
    <label className="relative shrink-0 cursor-pointer" title="שינוי דדליין">
      {chip}
      <input
        type="date"
        aria-label="דדליין למשימה"
        value={due ?? ''}
        onChange={e => onChange(e.target.value || null)}
        className="absolute inset-0 opacity-0 cursor-pointer"
      />
    </label>
  )
}
