'use client'

// "All of today's workouts in a row": shown after a workout of the day is saved.
// Next one waiting → "saved ✓ · next: X ▶"; none left → the day's summary (each workout, total time).

import { LuCircleCheck, LuClock, LuHourglass, LuPlay } from 'react-icons/lu'

export interface DayState {
  justSaved: string
  items: { calendarId: number; workoutId: number; name: string; done: boolean; minutes: number | null }[]
  next: { name: string; href: string } | null
}

export default function DayStepOverlay({ state, onNext, onFinish }: {
  state: DayState
  onNext: (href: string) => void
  onFinish: () => void
}) {
  const doneCount = state.items.filter(i => i.done).length
  const total = state.items.reduce((s, i) => s + (i.done ? i.minutes ?? 0 : 0), 0)

  return (
    <div
      data-flow
      role="dialog"
      aria-modal="true"
      aria-label={state.next ? 'האימון הבא' : 'סיכום היום'}
      dir="rtl"
      className="fixed inset-0 z-[95] bg-bg flex flex-col"
      style={{ paddingTop: 'env(safe-area-inset-top)', paddingBottom: 'env(safe-area-inset-bottom)' }}
    >
      <div className="flex-1 overflow-y-auto px-5 pt-10 pb-6 flex flex-col items-center gap-6 max-w-md mx-auto w-full">
        {state.next ? (
          <>
            <div className="w-20 h-20 rounded-full bg-success/15 grid place-items-center">
              <LuCircleCheck aria-hidden className="w-11 h-11 text-success" />
            </div>
            <div className="text-center">
              <p className="text-lg text-fg-2">{state.justSaved} נשמר</p>
              <p className="text-sm text-muted mt-1 tabular-nums">{doneCount} מתוך {state.items.length} אימונים היום</p>
            </div>
            <div className="w-full rounded-3xl border-2 border-accent bg-accent/10 p-5 text-center">
              <p className="text-sm font-bold text-accent">הבא בתור</p>
              <p className="text-2xl font-extrabold mt-1">{state.next.name}</p>
            </div>
          </>
        ) : (
          <>
            <div className="text-6xl" aria-hidden>🎉</div>
            <div className="text-center">
              <h1 className="text-2xl font-extrabold">סיימת את אימוני היום</h1>
              {total > 0 && (
                <p className="text-fg-2 mt-1 inline-flex items-center gap-1.5 tabular-nums">
                  <LuClock aria-hidden className="w-4 h-4" />{total} דק׳ בסך הכל
                </p>
              )}
            </div>
          </>
        )}

        <ul className="w-full flex flex-col gap-2">
          {state.items.map(i => (
            <li key={i.calendarId} className="flex items-center gap-3 min-h-12 px-3 rounded-2xl border border-line bg-surface">
              {i.done
                ? <LuCircleCheck aria-label="בוצע" className="w-5 h-5 text-success shrink-0" />
                : <LuHourglass aria-label="עוד לא" className="w-5 h-5 text-muted shrink-0" />}
              <span className={`flex-1 min-w-0 truncate font-semibold ${i.done ? '' : 'text-fg-2'}`}>{i.name}</span>
              {i.done && i.minutes ? <span className="text-sm text-muted tabular-nums">{i.minutes} דק׳</span> : null}
            </li>
          ))}
        </ul>
      </div>

      <div className="px-5 pb-5 pt-2 max-w-md mx-auto w-full flex flex-col gap-2">
        {state.next ? (
          <>
            <button type="button" onClick={() => onNext(state.next!.href)} className="h-16 rounded-2xl bg-accent text-on-accent text-lg font-extrabold inline-flex items-center justify-center gap-2">
              <LuPlay aria-hidden className="w-5 h-5" />המשך: {state.next.name}
            </button>
            <button type="button" onClick={onFinish} className="h-12 rounded-2xl border border-line-strong text-fg-2 font-bold">מספיק להיום</button>
          </>
        ) : (
          <button type="button" onClick={onFinish} className="h-16 rounded-2xl bg-accent text-on-accent text-lg font-extrabold">ללוח האימונים</button>
        )}
      </div>
    </div>
  )
}
