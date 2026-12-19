// CSV downloads for the dashboard ("drop it into an AI and ask"): the shown user's last year.
//   wellness  — one row per day filled in
//   training  — one row per logged set (with its workout), plus a row for every workout
//               that has no exercise sets (climbing-only, not done yet…)
// UTF-8 with a BOM so Excel shows the Hebrew; dates are Israel dates.
import { supabase } from '@/lib/supabaseClient'
import { addDays, ilDate, ilDateOfTimestamp } from '@/lib/reports/dates'

const VITALITY = ['אין כוח', 'תנועה קלה', 'אימון משמעותי', 'לפרק את הקיר']
const PAIN = ['ללא כאב', 'קל', 'בינוני', 'חזק']
const HAND: Record<string, string> = { Both: '', Right: 'ימין', Left: 'שמאל' }

const cell = (v: unknown) => {
  if (v === null || v === undefined) return ''
  const s = typeof v === 'boolean' ? (v ? 'כן' : 'לא') : String(v)
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s
}
const toCsv = (header: string[], rows: unknown[][]) =>
  '\uFEFF' + [header, ...rows].map(r => r.map(cell).join(',')).join('\r\n')

function download(name: string, csv: string) {
  const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }))
  const a = document.createElement('a')
  a.href = url
  a.download = name
  a.rel = 'noopener'
  a.style.display = 'none'
  document.body.appendChild(a)
  a.click()
  // keep the link (and its name) until the browser has taken the file
  setTimeout(() => { a.remove(); URL.revokeObjectURL(url) }, 4000)
}

/** every row of a query, past Supabase's 1000-row page */
async function fetchAll<T>(build: (from: number, to: number) => PromiseLike<{ data: T[] | null; error: { message: string } | null }>): Promise<T[]> {
  const out: T[] = []
  for (let from = 0; ; from += 1000) {
    const { data, error } = await build(from, from + 999)
    if (error) throw new Error(error.message)
    out.push(...(data ?? []))
    if (!data || data.length < 1000) return out
  }
}

/** file name part: some browsers drop a download name with Hebrew letters, so use the email's ASCII part */
const slug = (_name: string, email = '') => (email.split('@')[0] || 'export').replace(/[^A-Za-z0-9._-]/g, '') || 'export'

export async function exportWellnessCsv(email: string, name: string) {
  const today = ilDate(), since = addDays(today, -365)
  const rows = await fetchAll<{ Date: string; VitalityLevel: number | null; SleepHours: number | null; PainArea: string | null; PainLevel: number | null; Comments: string | null }>(
    (a, b) => supabase.from('WellnessLog')
      .select('Date, VitalityLevel, SleepHours, PainArea, PainLevel, Comments')
      .eq('Email', email).gte('Date', since).order('Date').range(a, b))
  const csv = toCsv(
    ['date', 'vitality_0_3', 'vitality', 'sleep_hours', 'pain_level_0_3', 'pain_level', 'pain_area', 'comments'],
    rows.map(r => [
      r.Date, r.VitalityLevel, r.VitalityLevel != null ? VITALITY[r.VitalityLevel] : '', r.SleepHours,
      r.PainLevel, r.PainLevel != null ? PAIN[r.PainLevel] : '', r.PainArea, r.Comments,
    ]))
  download(`wellness_${slug(name, email)}_${since}_${today}.csv`, csv)
  return rows.length
}

interface Cal { CalendarID: number; WorkoutID: number; StartTime: string; Completed: boolean | null; ActualMinutes: number | null; RPE: number | null; Deloading: boolean | null; Bonus?: boolean | null; ClimberNotes: string | null; CoachNotes: string | null }
interface Log { CalendarID: number | null; WorkoutID: number | null; ExerciseID: number | null; SetNumber: number | null; HandSide: string | null; RepsPlanned: number | null; RepsDone: number | null; WeightKG: number | null; DurationSec: number | null; RPE: number | null; Completed: boolean | null; Notes: string | null; CreatedAt: string | null }

export async function exportTrainingCsv(email: string, name: string) {
  const today = ilDate(), since = addDays(today, -365)
  const sinceTs = `${addDays(since, -1)}T00:00:00`
  const [cal, logs] = await Promise.all([
    fetchAll<Cal>((a, b) => supabase.from('Calendar')
      .select('CalendarID, WorkoutID, StartTime, Completed, ActualMinutes, RPE, Deloading, Bonus, ClimberNotes, CoachNotes')
      .eq('Email', email).gte('StartTime', sinceTs).lte('StartTime', `${addDays(today, 1)}T00:00:00`).order('StartTime').range(a, b)),
    fetchAll<Log>((a, b) => supabase.from('ExerciseLogs')
      .select('CalendarID, WorkoutID, ExerciseID, SetNumber, HandSide, RepsPlanned, RepsDone, WeightKG, DurationSec, RPE, Completed, Notes, CreatedAt')
      .eq('Email', email).gte('CreatedAt', sinceTs).order('CreatedAt').range(a, b)),
  ])
  const workoutIds = [...new Set([...cal.map(c => c.WorkoutID), ...logs.map(l => l.WorkoutID)].filter((x): x is number => x != null))]
  const exerciseIds = [...new Set(logs.map(l => l.ExerciseID).filter((x): x is number => x != null))]
  const [{ data: ws }, { data: exs }] = await Promise.all([
    workoutIds.length ? supabase.from('Workouts').select('WorkoutID, Name, Category').in('WorkoutID', workoutIds) : Promise.resolve({ data: [] }),
    exerciseIds.length ? supabase.from('Exercises').select('ExerciseID, Name, Category').in('ExerciseID', exerciseIds) : Promise.resolve({ data: [] }),
  ])
  const wBy = new Map((ws ?? []).map(w => [w.WorkoutID as number, w as { Name: string; Category: string | null }]))
  const eBy = new Map((exs ?? []).map(e => [e.ExerciseID as number, e as { Name: string; Category: string | null }]))
  const calBy = new Map(cal.map(c => [c.CalendarID, c]))
  const dateOf = (ts: string | null) => (ts ? ilDateOfTimestamp(ts) : '')

  type Row = { date: string; cells: unknown[] }
  const out: Row[] = []
  const workoutCells = (c: Cal | undefined, workoutId: number | null) => {
    const w = workoutId != null ? wBy.get(workoutId) : undefined
    return [
      c?.CalendarID ?? '', w?.Name ?? '', w?.Category ?? '',
      c ? !!c.Completed : '', c?.ActualMinutes ?? '', c?.RPE ?? '', c ? !!c.Deloading : '', c ? !!c.Bonus : '',
    ]
  }
  const withSets = new Set<number>()
  for (const l of logs) {
    const c = l.CalendarID != null ? calBy.get(l.CalendarID) : undefined
    if (l.CalendarID != null) withSets.add(l.CalendarID)
    const e = l.ExerciseID != null ? eBy.get(l.ExerciseID) : undefined
    const date = c ? dateOf(c.StartTime) : dateOf(l.CreatedAt)
    out.push({
      date,
      cells: [
        date, ...workoutCells(c, l.WorkoutID ?? c?.WorkoutID ?? null),
        e?.Name ?? '', e?.Category ?? '', l.SetNumber, HAND[l.HandSide ?? 'Both'] ?? l.HandSide,
        l.RepsPlanned, l.RepsDone, l.WeightKG, l.DurationSec, l.RPE, l.Completed, l.Notes,
        c?.ClimberNotes ?? '', c?.CoachNotes ?? '',
      ],
    })
  }
  for (const c of cal) {
    if (withSets.has(c.CalendarID)) continue
    const date = dateOf(c.StartTime)
    out.push({ date, cells: [date, ...workoutCells(c, c.WorkoutID), '', '', '', '', '', '', '', '', '', '', '', c.ClimberNotes ?? '', c.CoachNotes ?? ''] })
  }
  out.sort((a, b) => a.date.localeCompare(b.date))
  const csv = toCsv(
    ['date', 'calendar_id', 'workout', 'workout_category', 'workout_completed', 'actual_minutes', 'workout_rpe', 'deload', 'bonus',
      'exercise', 'exercise_category', 'set', 'side', 'reps_planned', 'reps_done', 'weight_kg', 'duration_sec', 'set_rpe', 'set_completed', 'set_notes',
      'climber_notes', 'coach_notes'],
    out.map(r => r.cells))
  download(`training_${slug(name, email)}_${since}_${today}.csv`, csv)
  return out.length
}

interface Climb {
  LogDateTime: string | null; ClimbType: string; GradeID: number | null; RouteName: string | null; Attempts: number | null; Successful: boolean | null
  LocationID: number | null; BoardTypeID: number | null; WorkoutID: number | null; CalendarID: number | null; Notes: string | null; VolumeScore: number | null
  RouteKey?: string | null; GoNumber?: number | null; ReachedTop?: boolean | null; Takes?: number | null; HeightPct?: number | null
}
const TYPE: Record<string, string> = { Boulder: 'בולדר', Board: 'בורד', Lead: 'הובלה' }

/** climbing log: one row per route (boulder / board) or per ascent (lead); LogDateTime is Israel time already */
export async function exportClimbingCsv(email: string, name: string) {
  const today = ilDate(), since = addDays(today, -365)
  const rows = await fetchAll<Climb>((a, b) => supabase.from('ClimbingLog')
    .select('*')
    .eq('Email', email).gte('LogDateTime', `${since} 00:00:00`).order('LogDateTime').range(a, b))
  const [{ data: bg }, { data: lg }, { data: locs }, { data: boards }] = await Promise.all([
    supabase.from('BoulderGrades').select('*'),
    supabase.from('LeadGrades').select('*'),
    supabase.from('ClimbingLocations').select('*'),
    supabase.from('BoardTypes').select('*'),
  ])
  const workoutIds = [...new Set(rows.map(r => r.WorkoutID).filter((x): x is number => x != null))]
  const { data: ws } = workoutIds.length ? await supabase.from('Workouts').select('WorkoutID, Name').in('WorkoutID', workoutIds) : { data: [] }
  type Any = Record<string, unknown>
  const by = (list: Any[] | null, key: string) => new Map((list ?? []).map(x => [x[key] as number, x]))
  const boulderBy = by(bg, 'BoulderGradeID'), leadBy = by(lg, 'LeadGradeID'), locBy = by(locs, 'LocationID'), boardBy = by(boards, 'BoardTypeID'), wBy = by(ws, 'WorkoutID')

  const csv = toCsv(
    ['date', 'time', 'type', 'grade', 'grade_alt', 'grade_id', 'route_name', 'location', 'board',
      'attempts', 'sent', 'lead_go', 'lead_reached_top', 'lead_takes', 'lead_height_pct', 'volume_score',
      'workout', 'calendar_id', 'route_key', 'notes'],
    rows.map(r => {
      const lead = r.ClimbType === 'Lead'
      const g = r.GradeID != null ? (lead ? leadBy : boulderBy).get(r.GradeID) : undefined
      return [
        (r.LogDateTime ?? '').slice(0, 10), (r.LogDateTime ?? '').slice(11, 16), TYPE[r.ClimbType] ?? r.ClimbType,
        g ? (lead ? g.FrenchGrade : g.VGrade) : '', g ? (lead ? g.YosemiteGrade : g.FontGrade) : '', r.GradeID,
        r.RouteName, r.LocationID != null ? locBy.get(r.LocationID)?.LocationName : '', r.BoardTypeID != null ? boardBy.get(r.BoardTypeID)?.BoardName : '',
        r.Attempts, r.Successful, r.GoNumber, r.ReachedTop, r.Takes, r.HeightPct, r.VolumeScore,
        r.WorkoutID != null ? wBy.get(r.WorkoutID)?.Name : '', r.CalendarID, r.RouteKey, r.Notes,
      ]
    }))
  download(`climbing_${slug(name, email)}_${since}_${today}.csv`, csv)
  return rows.length
}
