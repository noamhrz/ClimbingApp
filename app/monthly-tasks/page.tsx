'use client'

// All the monthly-session tasks in one place, by trainee: the trainee's tasks and the coach's
// (for that trainee), open ones first by deadline. A coach sees their trainees, an admin everyone,
// a trainee their own. Tick a task to mark it done; the deadline chip changes the deadline.

import { useCallback, useEffect, useMemo, useState } from 'react'
import Link from 'next/link'
import { useAuth } from '@/context/AuthContext'
import { supabase } from '@/lib/supabaseClient'
import { getUsersForSessions, setTodoDueDate, toggleAthleteTodo, toggleCoachTodo } from '@/lib/monthly-sessions-api'
import DueChip from '@/components/monthly/DueChip'
import { LuCheck, LuListChecks, LuLoaderCircle } from 'react-icons/lu'
import { addDays, ilDate } from '@/lib/reports/dates'

type Table = 'AthleteTodos' | 'CoachTodos'
interface Task {
  table: Table; TodoID: number; SessionID: number; Task: string
  Completed: boolean; CompletedAt: string | null; DueDate: string | null
}
interface Session { SessionID: number; Email: string; Year: number; Month: number }

const MONTHS = ['ינואר', 'פברואר', 'מרץ', 'אפריל', 'מאי', 'יוני', 'יולי', 'אוגוסט', 'ספטמבר', 'אוקטובר', 'נובמבר', 'דצמבר']
/** done tasks stay listed (with "כולל שבוצעו") for this many days */
const DONE_DAYS = 30

const byDue = (a: Task, b: Task) =>
  Number(a.Completed) - Number(b.Completed)
  || (a.DueDate ?? '9999').localeCompare(b.DueDate ?? '9999')
  || a.TodoID - b.TodoID

export default function MonthlyTasksPage() {
  const { currentUser } = useAuth()
  const role = (currentUser?.Role ?? 'user') as 'admin' | 'coach' | 'user'
  const isStaff = role !== 'user'

  const [people, setPeople] = useState<{ Email: string; Name: string }[]>([])
  const [sessions, setSessions] = useState<Map<number, Session>>(new Map())
  const [tasks, setTasks] = useState<Task[] | null>(null)
  const [showDone, setShowDone] = useState(false)
  const [whose, setWhose] = useState<'all' | Table>('all')
  const [busy, setBusy] = useState<string | null>(null)

  const load = useCallback(async () => {
    if (!currentUser) return
    const list = await getUsersForSessions(currentUser.Email, role)
    const ppl = isStaff ? list.filter(u => u.Email !== currentUser.Email) : list
    setPeople(ppl)
    if (!ppl.length) { setTasks([]); return }
    const { data: ss } = await supabase.from('MonthlySessions').select('SessionID, Email, Year, Month')
      .in('Email', ppl.map(p => p.Email))
    const sMap = new Map((ss ?? []).map(s => [s.SessionID as number, s as Session]))
    setSessions(sMap)
    const ids = [...sMap.keys()]
    if (!ids.length) { setTasks([]); return }
    const cols = 'TodoID, SessionID, Task, Completed, CompletedAt, DueDate'
    const [a, c] = await Promise.all([
      supabase.from('AthleteTodos').select(cols).in('SessionID', ids),
      isStaff ? supabase.from('CoachTodos').select(cols).in('SessionID', ids) : Promise.resolve({ data: [] }),
    ])
    setTasks([
      ...(a.data ?? []).map(t => ({ ...t, table: 'AthleteTodos' as const })),
      ...(c.data ?? []).map(t => ({ ...t, table: 'CoachTodos' as const })),
    ] as Task[])
  }, [currentUser, role, isStaff])

  useEffect(() => { load() }, [load])

  const doneSince = addDays(ilDate(), -DONE_DAYS)
  const groups = useMemo(() => {
    if (!tasks) return []
    const shown = tasks.filter(t =>
      (whose === 'all' || t.table === whose)
      && (!t.Completed || (showDone && (t.CompletedAt ?? '').slice(0, 10) >= doneSince)))
    return people
      .map(p => {
        const mine = shown.filter(t => sessions.get(t.SessionID)?.Email === p.Email).sort(byDue)
        // the trainee's latest session, for the "to the session" link
        const latest = [...sessions.values()].filter(s => s.Email === p.Email)
          .sort((x, y) => y.Year - x.Year || y.Month - x.Month)[0]
        const open = mine.filter(t => !t.Completed)
        const overdue = open.filter(t => t.DueDate && t.DueDate < ilDate()).length
        return { person: p, tasks: mine, open: open.length, overdue, latest }
      })
      .filter(g => g.tasks.length > 0)
      // who needs attention first: overdue, then most open tasks
      .sort((x, y) => y.overdue - x.overdue || y.open - x.open || x.person.Name.localeCompare(y.person.Name, 'he'))
  }, [tasks, people, sessions, whose, showDone, doneSince])

  const toggle = async (t: Task) => {
    const key = `${t.table}:${t.TodoID}`
    setBusy(key)
    const done = !t.Completed
    const ok = t.table === 'AthleteTodos' ? await toggleAthleteTodo(t.TodoID, done) : await toggleCoachTodo(t.TodoID, done)
    if (ok !== false) {
      setTasks(prev => prev?.map(x => x.table === t.table && x.TodoID === t.TodoID
        ? { ...x, Completed: done, CompletedAt: done ? new Date().toISOString() : null } : x) ?? null)
    }
    setBusy(null)
  }
  const changeDue = async (t: Task, due: string | null) => {
    await setTodoDueDate(t.table, t.TodoID, due)
    setTasks(prev => prev?.map(x => x.table === t.table && x.TodoID === t.TodoID ? { ...x, DueDate: due } : x) ?? null)
  }

  const totalOpen = groups.reduce((n, g) => n + g.open, 0)

  return (
    <div className="max-w-3xl mx-auto px-4 pt-6 pb-40" dir="rtl">
      <h1 className="text-2xl font-extrabold text-fg flex items-center gap-2">
        <LuListChecks aria-hidden className="w-6 h-6 text-accent" />משימות חודשיות
      </h1>
      <p className="text-sm text-muted mt-1">
        {isStaff ? 'כל המשימות מהפגישות החודשיות, לפי מתאמן.' : 'המשימות שלך מהפגישות החודשיות.'}
        {tasks && ` ${totalOpen} פתוחות.`}
      </p>

      <div className="flex flex-wrap items-center gap-2 mt-4">
        {isStaff && (
          <div className="inline-flex rounded-xl border border-line bg-raised p-1" role="group" aria-label="של מי">
            {([['all', 'הכול'], ['AthleteTodos', 'של המתאמנים'], ['CoachTodos', 'שלי']] as const).map(([k, label]) => (
              <button key={k} type="button" onClick={() => setWhose(k)} aria-pressed={whose === k}
                className={`h-9 px-3 rounded-lg text-sm font-semibold ${whose === k ? 'bg-accent text-on-accent' : 'text-fg-2 hover:text-fg'}`}>
                {label}
              </button>
            ))}
          </div>
        )}
        <button type="button" onClick={() => setShowDone(v => !v)} aria-pressed={showDone}
          className={`h-11 px-3 rounded-xl border text-sm font-semibold ${showDone ? 'border-success/50 bg-success/15 text-success' : 'border-line bg-raised text-fg-2'}`}>
          {showDone ? '✓ ' : ''}כולל שבוצעו ({DONE_DAYS} יום)
        </button>
      </div>

      {tasks === null ? (
        <p className="mt-10 text-center text-muted inline-flex w-full justify-center items-center gap-2">
          <LuLoaderCircle aria-hidden className="w-4 h-4 animate-spin" />טוען…
        </p>
      ) : groups.length === 0 ? (
        <p className="mt-10 text-center text-muted">אין משימות פתוחות 🎉</p>
      ) : (
        <div className="mt-5 flex flex-col gap-4">
          {groups.map(g => (
            <section key={g.person.Email} className="rounded-2xl border border-line bg-raised overflow-hidden">
              <header className="flex items-center gap-2 px-4 py-3 border-b border-line">
                <h2 className="font-extrabold text-fg">{g.person.Name}</h2>
                <span className="text-xs text-muted tabular-nums">{g.open} פתוחות</span>
                {g.overdue > 0 && <span className="text-xs font-bold text-danger bg-danger/15 rounded-full px-2 py-0.5">{g.overdue} באיחור</span>}
                {g.latest && (
                  <Link href={`/monthly-sessions?email=${encodeURIComponent(g.person.Email)}&month=${g.latest.Month}&year=${g.latest.Year}`}
                    className="ms-auto text-sm font-semibold text-accent hover:underline whitespace-nowrap">
                    לפגישה ←
                  </Link>
                )}
              </header>
              <ul className="divide-y divide-line">
                {g.tasks.map(t => {
                  const s = sessions.get(t.SessionID)
                  const key = `${t.table}:${t.TodoID}`
                  return (
                    <li key={key} className="flex items-start gap-3 px-4 py-3">
                      <button type="button" onClick={() => toggle(t)} disabled={busy === key}
                        aria-label={t.Completed ? 'סימון כלא בוצעה' : 'סימון כבוצעה'} aria-pressed={t.Completed}
                        className={`mt-0.5 w-7 h-7 shrink-0 rounded-lg border-2 grid place-items-center ${t.Completed ? 'bg-success border-success text-on-accent' : 'border-line-strong hover:border-success'}`}>
                        {busy === key ? <LuLoaderCircle aria-hidden className="w-4 h-4 animate-spin" /> : t.Completed && <LuCheck aria-hidden className="w-4 h-4" />}
                      </button>
                      <div className="flex-1 min-w-0">
                        <p className={`text-[15px] leading-snug break-words ${t.Completed ? 'line-through text-muted' : 'text-fg'}`}>{t.Task}</p>
                        <div className="mt-1.5 flex flex-wrap items-center gap-1.5 text-xs text-muted">
                          {isStaff && (
                            <span className={`rounded-full px-2 py-0.5 font-semibold ${t.table === 'CoachTodos' ? 'bg-accent/15 text-accent' : 'bg-info/15 text-info'}`}>
                              {t.table === 'CoachTodos' ? 'שלי' : 'מתאמן'}
                            </span>
                          )}
                          {s && <span>פגישת {MONTHS[s.Month - 1]}{s.Year !== new Date().getFullYear() ? ` ${s.Year}` : ''}</span>}
                        </div>
                      </div>
                      <DueChip due={t.DueDate} done={t.Completed} editable={isStaff} onChange={d => changeDue(t, d)} />
                    </li>
                  )
                })}
              </ul>
            </section>
          ))}
        </div>
      )}
    </div>
  )
}
