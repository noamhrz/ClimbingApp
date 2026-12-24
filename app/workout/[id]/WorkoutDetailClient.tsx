'use client'

import { useEffect, useState, useMemo, useCallback, useRef } from 'react'
import { useSearchParams, useRouter } from 'next/navigation'
import { supabase } from '@/lib/supabaseClient'
import { saveExerciseLogs, withOccurrence, allSets, setHasValues, SET_KEYS, type SetVals } from '@/lib/exercise-log-writes'
import { useAuth, useActiveUserEmail } from '@/context/AuthContext'
import { motion, AnimatePresence } from 'framer-motion'
import { ClimbingRoute, BoulderGrade, LeadGrade, ClimbingLocation, BoardType } from '@/types/climbing'
import WorkoutFlow, { FlowStep } from '@/components/workout-flow/WorkoutFlow'
import ExerciseStep, { Bests, exercisePR, exerciseSummary, LastValues } from '@/components/workout-flow/ExerciseStep'
import RestTimer from '@/components/workout-flow/RestTimer'
import ClimbStep from '@/components/workout-flow/ClimbStep'
import { climbSummary } from '@/components/workout-flow/climbSummary'
import { IntroStep, SummaryStep } from '@/components/workout-flow/IntroSummary'
import moment from 'moment-timezone'
import { ilDate, ilDateOfTimestamp } from '@/lib/reports/dates'
import { logTimeOf, logTimeNow } from '@/lib/log-time'
import { useFormDraft } from '@/lib/useFormDraft'
import { LuCircleCheck, LuLightbulb, LuLoaderCircle, LuMapPin, LuPlus, LuX } from 'react-icons/lu'
import { PageSkeleton } from '@/components/ui/Skeleton'
import ExercisePicker, { type PickedExercise } from '@/components/workout-flow/ExercisePicker'
import IntervalTimer from '@/components/workout-flow/IntervalTimer'
import DurationTimer from '@/components/workout-flow/DurationTimer'
import { FREE_SESSION_COLOR } from '@/lib/free-session'
import DayStepOverlay, { type DayState } from '@/components/workout-flow/DayStepOverlay'
import { parseDay, workoutHref } from '@/lib/day-sequence'

export default function WorkoutDetailClient({ id }: { id: number }) {
  const { activeUser, loading: authLoading } = useAuth()
  const activeEmail = useActiveUserEmail()
  const searchParams = useSearchParams()
  const router = useRouter()

  const emailFromQuery = searchParams.get('email')
  const calendarId = searchParams.get('calendar')
  const calendarIdNum = calendarId ? Number(calendarId) : null

  const email = emailFromQuery || activeEmail

  // Free session: exercises picked by the trainee (?free=1&ex=12,5,9), not the workout template
  const isFree = searchParams.get('free') === '1'
  const freeExParam = searchParams.get('ex') || ''
  const freeExIds = useMemo(() => freeExParam.split(',').map(Number).filter(n => n > 0), [freeExParam])
  const isFreeRef = useRef(isFree)
  const [showPicker, setShowPicker] = useState(false)

  const [workout, setWorkout] = useState<any>(null)
  const [loading, setLoading] = useState(true)
  const [calendarRow, setCalendarRow] = useState<any>(null)

  // Personal coach note for this trainee + workout (set in workout assignment)
  const [personalNote, setPersonalNote] = useState<string>('')
  useEffect(() => {
    if (!email || !id) return
    let cancelled = false
    supabase
      .from('WorkoutsForUser')
      .select('Notes, CoachNote')
      .eq('Email', email)
      .eq('WorkoutID', id)
      .maybeSingle()
      .then(({ data }) => {
        if (cancelled) return
        const note = (data?.Notes || data?.CoachNote || '').trim()
        setPersonalNote(note)
      })
    return () => { cancelled = true }
  }, [email, id])

  const [exercises, setExercises] = useState<any[]>([])
  const [exerciseForms, setExerciseForms] = useState<any[]>([])

  // New climbing state - using ClimbingRoute[]
  const [routes, setRoutes] = useState<ClimbingRoute[]>([])
  const [selectedLocation, setSelectedLocation] = useState<number | null>(null)
  const [actualMinutes, setActualMinutes] = useState<number | null>(null)   // actual workout time, optional
  // When the workout was opened (kept in the draft, so a reload doesn't restart it) and whether
  // actualMinutes was filled from it — then reaching the summary again keeps it up to date.
  const [startedAt, setStartedAt] = useState<number | null>(null)
  const [autoTime, setAutoTime] = useState(false)
  const [selectedBoardType, setSelectedBoardType] = useState<number | null>(null)

  const [leadGrades, setLeadGrades] = useState<LeadGrade[]>([])
  const [boulderGrades, setBoulderGrades] = useState<BoulderGrade[]>([])
  const [locations, setLocations] = useState<ClimbingLocation[]>([])
  const [boardTypes, setBoardTypes] = useState<BoardType[]>([])

  const [coachNotes, setCoachNotes] = useState<string | null>(null)
  const [climberNotes, setClimberNotes] = useState('')
  const [deloading, setDeloading] = useState(false)
  const [deloadingPercentage, setDeloadingPercentage] = useState<number | null>(null)

  // NEW: Add location modal state
  const [showAddLocationModal, setShowAddLocationModal] = useState(false)
  const [newLocationName, setNewLocationName] = useState('')
  const [savingLocation, setSavingLocation] = useState(false)

  // 🐛 FIX: Prevent double-submit
  const [isSaving, setIsSaving] = useState(false)
  // "all of today's workouts in a row" (?day=…): after saving, the next one or the day's summary
  const dayParamStr = searchParams.get('day') || ''
  const [dayState, setDayState] = useState<DayState | null>(null)

  const [toast, setToast] = useState<{ text: string; color: string } | null>(null)
  const showToast = (text: string, color: string, ms = 1600) => {
    setToast({ text, color })
    setTimeout(() => setToast(null), ms)
  }

  // === חישוב סטטוס תאריך ===
  const today = new Date()
  today.setHours(0, 0, 0, 0)

  let workoutDate: Date | null = null
  if (calendarRow?.StartTime) {
    workoutDate = new Date(calendarRow.StartTime)
    workoutDate.setHours(0, 0, 0, 0)
  }

  const isFutureWorkout = workoutDate && workoutDate > today
  const isPastWorkout = workoutDate && workoutDate < today
  const isTodayWorkout = workoutDate && workoutDate.getTime() === today.getTime()

  const formatDate = (dateStr: string) => {
    const d = new Date(dateStr)
    return d.toLocaleDateString('he-IL', { day: '2-digit', month: '2-digit', year: 'numeric' })
  }

  // NEW: Load locations function
  const loadLocations = async () => {
    const { data } = await supabase
      .from('ClimbingLocations')
      .select('*')
      .order('LocationName')
    
    setLocations(data || [])
  }

  // NEW: Add new location
  const handleAddLocation = async () => {
    if (!newLocationName.trim()) {
      showToast('⚠️ יש להזין שם מיקום', 'red')
      return
    }

    setSavingLocation(true)
    try {
      const { data, error } = await supabase
        .from('ClimbingLocations')
        .insert({
          LocationName: newLocationName.trim(),
          LocationType: 'Indoor', // Default
          City: '', // Can be filled later
          Country: 'Israel' // Default
        })
        .select()
        .single()

      if (error) throw error

      // Refresh locations list
      await loadLocations()

      // Auto-select new location
      setSelectedLocation(data.LocationID)

      // Close modal and reset
      setShowAddLocationModal(false)
      setNewLocationName('')

      showToast('✅ מיקום נוסף בהצלחה!', 'blue')
    } catch (error) {
      console.error('Error adding location:', error)
      showToast('❌ שגיאה בהוספת מיקום', 'red')
    } finally {
      setSavingLocation(false)
    }
  }

  // ── workout flow ──────────────────────────────────────────
  const [step, setStepRaw] = useState(0)
  const [lastExStep, setLastExStep] = useState<number | null>(null)
  // set-by-set flow: the current screen's "finish set", and a screen to jump to once it exists
  const finishRef = useRef<(() => 'next' | 'stay' | 'blocked') | null>(null)
  const [pendingSlot, setPendingSlot] = useState<{ k: number; set: number } | null>(null)
  // interval timer running for exercise k, from set `from`, for `count` sets
  // kind: 'interval' (repeaters, IntervalWorkSec) or 'duration' (an exercise measured in time)
  const [timer, setTimer] = useState<{ k: number; from: number; count: number; kind: 'interval' | 'duration' } | null>(null)
  const timerLastSet = useRef<number | null>(null)
  const [backToSummary, setBackToSummary] = useState(false) // editing one exercise from the summary
  const [lastByExercise, setLastByExercise] = useState<Record<string, LastValues>>({}) // key: ExerciseID:Occurrence
  const [defaultGrades, setDefaultGrades] = useState<Partial<Record<'Boulder' | 'Board' | 'Lead', number>>>({})
  const [defaultClimbType, setDefaultClimbType] = useState<'Boulder' | 'Board' | 'Lead' | undefined>(undefined)

  // Exercise history (all of it, a few columns): last session per exercise for "last time",
  // and the best ever per exercise and side for "new record". Computed here, nothing stored.
  const [bestsByExercise, setBestsByExercise] = useState<Record<number, Bests>>({})
  const exerciseIdsKey = exercises.map(e => `${e.ExerciseID}:${e.isDuration ? 1 : 0}`).join(',')

  // Exercises with a photo form check (Exercises.FormCheckTemplate): they get a "בדיקת צורה" button
  const [formCheckIds, setFormCheckIds] = useState<Set<number>>(new Set())
  const formIdsKey = [...new Set(exercises.map(e => e.ExerciseID))].sort().join(',')
  useEffect(() => {
    const ids = formIdsKey.split(',').filter(Boolean).map(Number)
    if (!ids.length) return
    let cancelled = false
    supabase.from('Exercises').select('ExerciseID').in('ExerciseID', ids).not('FormCheckTemplate', 'is', null)
      .then(({ data }) => { if (!cancelled && data) setFormCheckIds(new Set(data.map(x => x.ExerciseID as number))) })
    return () => { cancelled = true }
  }, [formIdsKey])

  // Alternative exercises (⇄) set in the workout editor (WorkoutsExercises.AltExerciseID): details by ID
  type AltInfo = { ExerciseID: number; Name: string; Description: string | null; IsSingleHand: boolean; isDuration: boolean; ImageURL: string | null; VideoURL: string | null }
  const [altInfo, setAltInfo] = useState<Record<number, AltInfo>>({})
  const altIdsKey = [...new Set(exercises.map(e => e.AltExerciseID).filter(Boolean))].sort().join(',')
  useEffect(() => {
    const ids = altIdsKey.split(',').filter(Boolean).map(Number).filter(id => !altInfo[id])
    if (!ids.length) return
    let cancelled = false
    supabase.from('Exercises').select('ExerciseID, Name, Description, IsSingleHand, isDuration, ImageURL, VideoURL').in('ExerciseID', ids)
      .then(({ data }) => {
        if (cancelled || !data) return
        setAltInfo(prev => ({ ...prev, ...Object.fromEntries(data.map(x => [x.ExerciseID, x as AltInfo])) }))
      })
    return () => { cancelled = true }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [altIdsKey])
  useEffect(() => {
    if (!email || !exerciseIdsKey) return
    let cancelled = false
    const pairs = exerciseIdsKey.split(',').map(p => p.split(':').map(Number))
    const ids = pairs.map(p => p[0])
    const isDur = Object.fromEntries(pairs.map(([id, d]) => [id, d === 1]))
    ;(async () => {
      type Row = { ExerciseID: number; HandSide: string | null; RepsDone: number | null; DurationSec: number | null; WeightKG: number | null; RPE: number | null; CalendarID: number | null; CreatedAt: string | null; Occurrence: number | null; SetNumber: number | null }
      const rows: Row[] = []
      for (let from = 0; from < 20000; from += 1000) {
        const { data, error } = await supabase
          .from('ExerciseLogs')
          .select('ExerciseID, HandSide, RepsDone, DurationSec, WeightKG, RPE, CalendarID, CreatedAt, Occurrence, SetNumber')
          .eq('Email', email)
          .eq('Completed', true)
          .in('ExerciseID', ids)
          .order('CreatedAt', { ascending: false, nullsFirst: false }) // old rows without a date go last, not first
          .range(from, from + 999)
        if (error || !data) break
        rows.push(...(data as Row[]))
        if (data.length < 1000) break
      }
      if (cancelled) return

      // last session per exercise; inside it, each appearance and set (sets 2+ in MoreSets)
      const last: Record<string, LastValues> = {}
      const sessionOf: Record<number, number | null> = {}
      const bests: Record<number, Bests> = {}
      for (const l of rows) {
        if (calendarIdNum && l.CalendarID === calendarIdNum) continue // not this same workout
        const left = l.HandSide === 'Left'

        // last session
        if (!(l.ExerciseID in sessionOf)) sessionOf[l.ExerciseID] = l.CalendarID
        if (sessionOf[l.ExerciseID] === l.CalendarID) {
          const key = `${l.ExerciseID}:${l.Occurrence ?? 1}`
          const o = (last[key] ??= { date: l.CreatedAt ? formatDate(l.CreatedAt) : null, MoreSets: [] })
          const setNo = l.SetNumber ?? 1
          let target = o as unknown as Record<string, unknown>
          if (setNo > 1) {
            const more = o.MoreSets!
            while (more.length < setNo - 1) more.push({})
            target = more[setNo - 2] as Record<string, unknown>
          }
          const vals = left
            ? { RepsDoneLeft: l.RepsDone, DurationSecLeft: l.DurationSec, WeightKGLeft: l.WeightKG, RPELeft: l.RPE }
            : { RepsDone: l.RepsDone, DurationSec: l.DurationSec, WeightKG: l.WeightKG, RPE: l.RPE }
          const has = left ? target.RepsDoneLeft != null || target.DurationSecLeft != null : target.RepsDone != null || target.DurationSec != null
          if (!has) Object.assign(target, vals)
        }

        // best ever
        const prim = isDur[l.ExerciseID] ? l.DurationSec : l.RepsDone
        if (prim == null || prim <= 0) continue
        const side = left ? 'L' : 'R'
        const b = ((bests[l.ExerciseID] ??= {})[side] ??= { w: null, atW: null, prim: null })
        const w = l.WeightKG ?? 0
        b.prim = Math.max(b.prim ?? 0, prim)
        if (b.w == null || w > b.w) { b.w = w; b.atW = prim }
        else if (w === b.w) b.atW = Math.max(b.atW ?? 0, prim)
      }
      setLastByExercise(last)
      setBestsByExercise(bests)
    })()
    return () => { cancelled = true }
  }, [email, exerciseIdsKey, calendarIdNum])

  // Actual time the last time this trainee did this workout — used by "same as last time"
  const [lastActualMinutes, setLastActualMinutes] = useState<number | null>(null)
  useEffect(() => {
    if (!email || !id) return
    let cancelled = false
    let q = supabase
      .from('Calendar')
      .select('ActualMinutes')
      .eq('Email', email)
      .eq('WorkoutID', id)
      .eq('Completed', true)
      .not('ActualMinutes', 'is', null)
      .order('StartTime', { ascending: false })
      .limit(1)
    if (calendarIdNum) q = q.neq('CalendarID', calendarIdNum)
    q.then(({ data }) => { if (!cancelled) setLastActualMinutes(data?.[0]?.ActualMinutes ?? null) })
    return () => { cancelled = true }
  }, [email, id, calendarIdNum])

  // reopen at the step where the trainee stopped (stored per workout, with the draft)
  const stepKey = `${calendarIdNum ? `workout-draft-${calendarIdNum}` : `workout-draft-new-${id}`}-step`
  const [stepRestored, setStepRestored] = useState(false)
  // the clock starts when the workout is on screen (a restored draft brings back its own start)
  if (!loading && startedAt == null) setStartedAt(Date.now())
  if (!loading && !stepRestored) {
    setStepRestored(true)
    try {
      const saved = Number(localStorage.getItem(stepKey))
      if (saved > 0) setStepRaw(saved)
    } catch { /* storage unavailable */ }
  }

  // rest timer
  const [rest, setRest] = useState<{ endsAt: number; total: number } | null>(null)
  const startRest = (sec: number) => setRest({ endsAt: Date.now() + sec * 1000, total: sec })

  // climbing: start from the type and grades this climber logged most recently.
  // The type comes from the last time THIS workout was done (a boulder session stays boulder
  // even if the climber's last log was lead); first time → a hint in the workout's name; else the last log.
  const wantsClimbing = !!workout?.containClimbing
  const workoutName = workout?.Name ?? ''
  useEffect(() => {
    if (!email || !wantsClimbing) return
    let cancelled = false
    supabase
      .from('ClimbingLog')
      .select('ClimbType, GradeID, LogDateTime, LocationID, BoardTypeID, WorkoutID')
      .eq('Email', email)
      .order('LogDateTime', { ascending: false })
      .limit(60)
      .then(({ data }) => {
        if (cancelled || !data?.length) return
        const g: Partial<Record<'Boulder' | 'Board' | 'Lead', number>> = {}
        for (const r of data) {
          const t = r.ClimbType as 'Boulder' | 'Board' | 'Lead'
          if (r.GradeID && g[t] == null) g[t] = r.GradeID
        }
        setDefaultGrades(g)
        const sameWorkout = data.find(r => r.WorkoutID != null && Number(r.WorkoutID) === Number(id))
        const byName = /הובלה|ליד|lead/i.test(workoutName) ? 'Lead'
          : /בורד|לוח|קילטר|מונבורד|board|kilter|moon/i.test(workoutName) ? 'Board'
          : /בולדר|boulder/i.test(workoutName) ? 'Boulder' : null
        setDefaultClimbType((sameWorkout?.ClimbType ?? byName ?? data[0].ClimbType) as 'Boulder' | 'Board' | 'Lead')
        // start from last session's location and board (still changeable)
        const lastLoc = data.find(r => r.LocationID)?.LocationID
        if (lastLoc) setSelectedLocation(prev => prev ?? lastLoc)
        const lastBoard = data.find(r => r.BoardTypeID)?.BoardTypeID
        if (lastBoard) setSelectedBoardType(prev => prev ?? lastBoard)
      })
    return () => { cancelled = true }
  }, [email, wantsClimbing, id, workoutName])

  // === Draft persistence ===
  const draftKey = calendarIdNum
    ? `workout-draft-${calendarIdNum}`
    : isFree ? `workout-draft-free-${freeExParam}` : `workout-draft-new-${id}`

  const draftState = useMemo(() => ({
    exerciseForms,
    routes,
    selectedLocation,
    selectedBoardType,
    climberNotes,
    deloading,
    deloadingPercentage,
    actualMinutes,
    startedAt,
    autoTime,
  }), [exerciseForms, routes, selectedLocation, selectedBoardType, climberNotes, deloading, deloadingPercentage, actualMinutes, startedAt, autoTime])

  const onDraftRestore = useCallback((draft: typeof draftState) => {
    if (draft.exerciseForms?.length > 0 && isFreeRef.current) {
      // free session: the draft is the session (including exercises added along the way)
      setExerciseForms(draft.exerciseForms)
      setExercises(draft.exerciseForms)
    } else if (draft.exerciseForms?.length > 0) {
      setExerciseForms(prev => {
        // If exercises are already loaded from server, merge only user-entered performance
        // data into them — never replace the exercise structure (prevents stale level from overriding)
        if (prev.length > 0) {
          return prev.map((ex, i) => {
            // same position first (an exercise can appear twice), else same exercise + appearance
            const atIndex = draft.exerciseForms[i]
            const saved = atIndex?.ExerciseID === ex.ExerciseID
              ? atIndex
              : draft.exerciseForms.find((d: any) => d.ExerciseID === ex.ExerciseID && (d.Occurrence ?? 1) === (ex.Occurrence ?? 1))
            if (!saved) return ex
            return {
              ...ex,
              RepsDone: saved.RepsDone,
              DurationSec: saved.DurationSec,
              WeightKG: saved.WeightKG,
              RPE: saved.RPE,
              Notes: saved.Notes,
              Completed: saved.Completed,
              RepsDoneLeft: saved.RepsDoneLeft,
              DurationSecLeft: saved.DurationSecLeft,
              WeightKGLeft: saved.WeightKGLeft,
              RPELeft: saved.RPELeft,
              NotesLeft: saved.NotesLeft,
              CompletedLeft: saved.CompletedLeft,
              MoreSets: saved.MoreSets ?? [],
            }
          })
        }
        // Exercises not loaded yet — restore fully
        return draft.exerciseForms
      })
    }
    if (draft.routes) setRoutes(draft.routes)
    if (draft.selectedLocation !== undefined) setSelectedLocation(draft.selectedLocation)
    if (draft.selectedBoardType !== undefined) setSelectedBoardType(draft.selectedBoardType)
    if (draft.climberNotes !== undefined) setClimberNotes(draft.climberNotes)
    if (draft.deloading !== undefined) setDeloading(draft.deloading)
    if (draft.deloadingPercentage !== undefined) setDeloadingPercentage(draft.deloadingPercentage)
    if (draft.actualMinutes !== undefined) setActualMinutes(draft.actualMinutes)
    if (draft.startedAt) setStartedAt(draft.startedAt)
    if (draft.autoTime !== undefined) setAutoTime(!!draft.autoTime)
  }, [])

  const { clearDraft } = useFormDraft(draftKey, draftState, !loading, onDraftRestore)

    useEffect(() => {
    let isMounted = true

    const load = async () => {
      if (!id) return
      if (!email) return  // wait for auth/email — needed for dynamic exercise level lookup
      try {
        // Independent queries start together: reference tables, calendar row, workout, its exercises
        const gradesP = Promise.all([
          supabase.from('LeadGrades').select('*').order('LeadGradeID'),
          supabase.from('BoulderGrades').select('*').order('BoulderGradeID'),
          supabase.from('ClimbingLocations').select('*').order('LocationName'),
          supabase.from('BoardTypes').select('*').order('BoardName'),
        ])
        const [{ data: c }, { data: w }, { data: rels }] = await Promise.all([
          calendarIdNum
            ? supabase.from('Calendar').select('*').eq('CalendarID', calendarIdNum).maybeSingle()
            : Promise.resolve({ data: null }),
          supabase.from('Workouts').select('*').eq('WorkoutID', id).maybeSingle(),
          isFree
            ? Promise.resolve({ data: freeExIds.map((ExerciseID, i) => ({ ExerciseID, Block: 1, Order: i + 1 })) as any[] })
            : supabase
              .from('WorkoutsExercises')
              .select('ExerciseID, Block, Sets, Reps, Duration, Rest, Order, Superset, AltExerciseID, AltReps, AltDuration, IntervalWorkSec, IntervalRestSec, Bonus')
              .eq('WorkoutID', id)
              .order('Block')
              .order('Order'),
        ])

        if (calendarIdNum) {
          if (c && isMounted) {
            setCalendarRow(c)
            setClimberNotes(c.ClimberNotes || '')
            setDeloading(c.Deloading || false)
            setDeloadingPercentage(c.DeloadingPercentage || null)
          }
        }

        if (!isMounted) return

        setWorkout(w)
        setCoachNotes(w?.WorkoutNotes || null)
        if (w) {
          w.containExercise = w?.containExercise === true || w?.containExercise === 'true'
          w.containClimbing = w?.containClimbing === true || w?.containClimbing === 'true'
        }

        let mapped: any[] = []
        if (rels?.length) {
          const ids = rels.map((r: any) => r.ExerciseID)
          const { data: exs } = await supabase
            .from('Exercises')
            .select('ExerciseID, Name, Description, IsSingleHand, isDuration, ImageURL, VideoURL, is_dynamic, RoadmapCategoryID')
            .in('ExerciseID', ids)

          if (exs?.length) {
            const exsById: Record<number, any> = {}
            for (const x of exs) exsById[x.ExerciseID] = x
            mapped = rels.map((rel) => {
              const x = exsById[rel.ExerciseID]
              if (!x) return null
              return {
                ExerciseID: x.ExerciseID,
                Name: x.Name,
                Description: x.Description,
                IsSingleHand: x.IsSingleHand,
                isDuration: x.isDuration,
                ImageURL: x.ImageURL,
                VideoURL: x.VideoURL,
                is_dynamic: x.is_dynamic || false,
                RoadmapCategoryID: x.RoadmapCategoryID || null,
                Block: rel.Block || 1,
                Superset: !!rel.Superset,
                AltExerciseID: rel.AltExerciseID ?? null,
                AltReps: rel.AltReps ?? null,
                AltDuration: rel.AltDuration ?? null,
                IntervalWorkSec: rel.IntervalWorkSec ?? null,
                Bonus: !!rel.Bonus,
                IntervalRestSec: rel.IntervalRestSec ?? null,
                Sets: rel.Sets || null,
                Reps: rel.Reps || null,
                Duration: rel.Duration || null,
                Rest: rel.Rest || null,
                RepsDone: null,
                DurationSec: null,
                WeightKG: null,
                RPE: null,
                Notes: '',
                Completed: false,
                RepsDoneLeft: null,
                DurationSecLeft: null,
                WeightKGLeft: null,
                RPELeft: null,
                NotesLeft: '',
                CompletedLeft: false,
              }
            }).filter(Boolean)
          }

          // Expand dynamic exercises into their concrete exercises for this user's level
          const dynamicExs = mapped.filter(m => m.is_dynamic && m.RoadmapCategoryID)
          if (dynamicExs.length > 0) {
            const catIds = [...new Set(dynamicExs.map(m => m.RoadmapCategoryID as number))]

            // User's current level (API route, service role) and the categories' levels — in parallel
            const progressP = (async (): Promise<{ CategoryID: number; CurrentLevel: number }[]> => {
              const { data: { session } } = await supabase.auth.getSession()
              if (!session || !email) return []
              try {
                const res = await fetch(`/api/admin/roadmap/progress?email=${encodeURIComponent(email)}`, {
                  headers: { Authorization: `Bearer ${session.access_token}` },
                })
                return res.ok ? await res.json() : []
              } catch {
                return [] // fallback: level 0
              }
            })()
            const levelsP = supabase
              .from('RoadmapLevels')
              .select('LevelID, CategoryID, LevelNumber')
              .in('CategoryID', catIds)
            const [progressRows, { data: levelsRows }] = await Promise.all([progressP, levelsP])

            const levelNumByCategory: Record<number, number> = {}
            for (const catId of catIds) levelNumByCategory[catId] = 0
            for (const row of progressRows) levelNumByCategory[row.CategoryID] = row.CurrentLevel
            const levelIdByCategory: Record<number, number | null> = {}
            for (const catId of catIds) {
              const targetNum = levelNumByCategory[catId]
              const found = (levelsRows || []).find(l => l.CategoryID === catId && l.LevelNumber === targetNum)
              levelIdByCategory[catId] = found?.LevelID ?? null
            }
            // Fetch dynamic_exercise_items for all dynamic exercises at the resolved levels
            const dynamicExIds = dynamicExs.map(m => m.ExerciseID)
            const resolvedLevelIds = Object.values(levelIdByCategory).filter(Boolean) as number[]

            let concreteItemMap: Record<number, any[]> = {}
            if (resolvedLevelIds.length > 0) {
              const { data: itemRows } = await supabase
                .from('dynamic_exercise_items')
                .select('DynamicExerciseID, ExerciseID, LevelID, Sets, Reps, Duration, Rest, Order')
                .in('DynamicExerciseID', dynamicExIds)
                .in('LevelID', resolvedLevelIds)
                .order('Order')

              if (itemRows?.length) {
                const concreteIds = [...new Set(itemRows.map(i => i.ExerciseID as number))]
                const { data: concreteExsRows } = await supabase
                  .from('Exercises')
                  .select('ExerciseID, Name, IsSingleHand, isDuration, ImageURL, VideoURL')
                  .in('ExerciseID', concreteIds)

                const concreteExMap: Record<number, any> = {}
                for (const ex of concreteExsRows || []) concreteExMap[ex.ExerciseID] = ex

                for (const item of itemRows) {
                  if (!concreteItemMap[item.DynamicExerciseID]) concreteItemMap[item.DynamicExerciseID] = []
                  concreteItemMap[item.DynamicExerciseID].push({ ...item, exercise: concreteExMap[item.ExerciseID] })
                }
              }
            }

            // Replace each dynamic exercise entry with its concrete exercises
            const expandedMapped: any[] = []
            for (const m of mapped) {
              if (!m.is_dynamic || !m.RoadmapCategoryID) {
                expandedMapped.push(m)
                continue
              }
              const levelId = levelIdByCategory[m.RoadmapCategoryID]
              const items = (levelId ? concreteItemMap[m.ExerciseID] : []) || []
              for (const item of items) {
                if (!item.exercise) continue
                expandedMapped.push({
                  ExerciseID: item.exercise.ExerciseID,
                  Name: item.exercise.Name,
                  Description: null,
                  IsSingleHand: item.exercise.IsSingleHand,
                  isDuration: item.exercise.isDuration,
                  ImageURL: item.exercise.ImageURL,
                  VideoURL: item.exercise.VideoURL,
                  is_dynamic: false,
                  RoadmapCategoryID: null,
                  Block: m.Block,
                  Superset: m.Superset,
                  Sets: item.Sets || null,
                  Reps: item.Reps || null,
                  Duration: item.Duration || null,
                  Rest: item.Rest || null,
                  RepsDone: null,
                  DurationSec: null,
                  WeightKG: null,
                  RPE: null,
                  Notes: '',
                  Completed: false,
                  RepsDoneLeft: null,
                  DurationSecLeft: null,
                  WeightKGLeft: null,
                  RPELeft: null,
                  NotesLeft: '',
                  CompletedLeft: false,
                })
              }
            }
            mapped = expandedMapped
          }
        }

        if (!isMounted) return

        mapped = withOccurrence(mapped) // 1st, 2nd ... time an exercise appears in this workout
        setExercises(mapped)
        setExerciseForms(mapped)

        const [lg, bg, loc, bt] = await gradesP

        if (!isMounted) return

        setLeadGrades(lg.data || [])
        setBoulderGrades(bg.data || [])
        setLocations(loc.data || [])
        setBoardTypes(bt.data || [])
      } catch (err) {
        console.error('❌ שגיאה בטעינה:', err)
      } finally {
        if (isMounted) {
          setLoading(false)
        }
      }
    }
    load()

    return () => {
      isMounted = false
    }
  }, [id, calendarIdNum, email])

  // === שינוי תרגיל ===
  // Free session: add exercises along the way; jump to the first one added
  const addFreeExercises = (picked: PickedExercise[]) => {
    setShowPicker(false)
    if (!picked.length) return
    const entries = picked.map(x => ({
      ExerciseID: x.ExerciseID, Name: x.Name, Description: x.Description, IsSingleHand: x.IsSingleHand,
      isDuration: x.isDuration, ImageURL: x.ImageURL, VideoURL: x.VideoURL, is_dynamic: false, RoadmapCategoryID: null,
      Block: 1, Sets: null, Reps: null, Duration: null, Rest: null,
      RepsDone: null, DurationSec: null, WeightKG: null, RPE: null, Notes: '', Completed: false,
      RepsDoneLeft: null, DurationSecLeft: null, WeightKGLeft: null, RPELeft: null, NotesLeft: '', CompletedLeft: false,
    }))
    const at = exerciseForms.length
    setExerciseForms(prev => withOccurrence([...prev, ...entries]))
    setExercises(prev => withOccurrence([...prev, ...entries]))
    setBackToSummary(false)
    setPendingSlot({ k: at, set: 0 })
  }

  // ⇄ swap exercise k for its alternative today: same place and plan, empty values; the sets are
  // saved under the exercise actually done, so its own history and PRs stay right
  const swapToAlt = (k: number) => {
    const f0 = exerciseForms[k]
    const alt = f0?.AltExerciseID ? altInfo[f0.AltExerciseID] : undefined
    if (!alt) return
    // remember the one being left, so ⇄ swaps back
    setAltInfo(prev => ({ ...prev, [f0.ExerciseID]: {
      ExerciseID: f0.ExerciseID, Name: f0.Name, Description: f0.Description ?? null, IsSingleHand: !!f0.IsSingleHand,
      isDuration: !!f0.isDuration, ImageURL: f0.ImageURL ?? null, VideoURL: f0.VideoURL ?? null,
    } }))
    const swap = (f: any) => {
      const next: any = {
        ...f, ExerciseID: alt.ExerciseID, Name: alt.Name, Description: alt.Description,
        IsSingleHand: alt.IsSingleHand, isDuration: alt.isDuration, ImageURL: alt.ImageURL, VideoURL: alt.VideoURL,
        AltExerciseID: f.ExerciseID,
        // the plan's numbers trade places: the alternative's reps/time in, the original's kept for swapping back
        Reps: f.AltReps ?? f.Reps, Duration: f.AltDuration ?? f.Duration,
        AltReps: f.AltReps != null ? f.Reps : null, AltDuration: f.AltDuration != null ? f.Duration : null,
        IsAlt: !f.IsAlt, AltOfName: f.IsAlt ? null : f.Name,
        MoreSets: [], Notes: '', NotesLeft: '',
      }
      for (const key of SET_KEYS) next[key] = null
      return next
    }
    setExerciseForms(prev => withOccurrence(prev.map((f, i) => (i === k ? swap(f) : f))))
    setExercises(prev => withOccurrence(prev.map((f, i) => (i === k ? swap(f) : f))))
  }

  // write one set's values (set 1 = the entry's own fields, set 2+ = MoreSets)
  const writeSet = (k: number, idx: number, vals: Record<string, any>) => {
    setExerciseForms(prev => prev.map((f, i) => {
      if (i !== k) return f
      const sets = allSets(f)
      // weight: what is on this set, else the set before it
      const prevW = [...sets.slice(0, idx + 1)].reverse().find(x => x?.WeightKG != null)?.WeightKG ?? null
      const prevWL = [...sets.slice(0, idx + 1)].reverse().find(x => x?.WeightKGLeft != null)?.WeightKGLeft ?? null
      const v = { ...vals, WeightKG: sets[idx]?.WeightKG ?? prevW,
        ...('RepsDoneLeft' in vals ? { WeightKGLeft: sets[idx]?.WeightKGLeft ?? prevWL ?? sets[idx]?.WeightKG ?? prevW } : {}) }
      if (idx === 0) return { ...f, ...v }
      const more = [...((f.MoreSets as any[]) ?? [])]
      while (more.length < idx) more.push({})
      more[idx - 1] = { ...more[idx - 1], ...v }
      return { ...f, MoreSets: more }
    }))
  }

  const handleExerciseChange = (i: number, data: any) => {
    setExerciseForms((prev) => {
      const next = [...prev]
      next[i] = { ...next[i], ...data }
      return next
    })
  }

  // Check what workout contains
  const containsExercises = workout?.containExercise && exercises.length > 0
  const containsClimbing = workout?.containClimbing

  // === מעבר לביצוע היום ===
  const handleConvertToToday = async () => {
    if (!calendarIdNum) {
      showToast('❌ שגיאה: לא נמצא מזהה אימון', 'red')
      return
    }

    // DB timestamps (StartTime, CreatedAt, UpdatedAt) are stored in UTC
    const now = moment.utc().format('YYYY-MM-DD HH:mm:ss')

    try {
      const { error } = await supabase
        .from('Calendar')
        .update({ 
          StartTime: now,
          EndTime: moment.utc().add(1, 'hour').format('YYYY-MM-DD HH:mm:ss')
        })
        .eq('CalendarID', calendarIdNum)

      if (error) throw error

      showToast('✅ האימון עודכן להיום!', 'blue')
      
      setTimeout(() => {
        window.location.reload()
      }, 800)
    } catch (err) {
      console.error('❌ שגיאה בעדכון תאריך:', err)
      showToast('❌ שגיאה בעדכון תאריך', 'red')
    }
  }

  // === שמירה - UPDATED WITH DOUBLE-SUBMIT FIX ===
  const onComplete = async () => {
    // 🐛 FIX: Prevent double-submit
    if (isSaving) {
      return // Already saving, ignore additional clicks
    }

    if (!email || !workout) {
      showToast('❌ אין אימייל פעיל', 'red')
      return
    }

    // Validation for climbing
    if (workout.containClimbing && routes.length > 0 && !selectedLocation) {
      showToast('❌ נא לבחור מיקום', 'red')
      return
    }

    setIsSaving(true) // 🐛 FIX: Set saving state

    // DB timestamps (StartTime, CreatedAt, UpdatedAt) are stored in UTC
    const now = moment.utc().format('YYYY-MM-DD HH:mm:ss')

    // A workout scheduled for a future day that is saved today was done today: the routes get today's
    // date and the calendar entry moves to today. Otherwise two sessions (today's, and the one
    // planned for tomorrow but done today) end up on the same day in the stats.
    const doneEarly = !!calendarRow?.StartTime && ilDateOfTimestamp(calendarRow.StartTime) > ilDate()
    // LogDateTime is Israel local time (every reader takes its date as-is); StartTime is UTC
    const logDateTime = calendarRow?.StartTime && !doneEarly
      ? logTimeOf(calendarRow.StartTime)
      : logTimeNow()

    try {
      let activeCalendarId = calendarIdNum
      
      if (!activeCalendarId) {
        const { data: newCal, error: calErr } = await supabase
          .from('Calendar')
          .insert({
            Email: email,
            WorkoutID: id,
            StartTime: now,
            TimeOfDay: 'Morning',
            Completed: true,
            Deloading: deloading,
            Color: isFree ? FREE_SESSION_COLOR : deloading ? 'lightgreen' : 'green',
            ClimberNotes: climberNotes,
            CreatedAt: now,
          })
          .select('CalendarID')
          .single()
        if (calErr) throw calErr
        activeCalendarId = newCal.CalendarID
      } else {
        const { error: updErr } = await supabase
          .from('Calendar')
          .update({ 
            Completed: true, 
            Color: deloading ? 'lightgreen' : 'green',
            ClimberNotes: climberNotes,
            ...(doneEarly ? { StartTime: now, EndTime: moment.utc().add(1, 'hour').format('YYYY-MM-DD HH:mm:ss') } : {}),
          })
          .eq('CalendarID', activeCalendarId)
        if (updErr) throw updErr
      }

      // Actual workout time — separate update so a missing column can never block saving the workout
      if (actualMinutes != null) {
        const { error: minErr } = await supabase
          .from('Calendar')
          .update({ ActualMinutes: Math.round(actualMinutes) })
          .eq('CalendarID', activeCalendarId)
        if (minErr) console.warn('ActualMinutes not saved:', minErr.message)
      }

      // === תרגילים ===
      // One row per exercise + side + appearance + set (lib/exercise-log-writes.ts)
      if (workout.containExercise && exerciseForms.length > 0) {
        await saveExerciseLogs({
          calendarId: activeCalendarId as number,
          hasExisting: !!calendarIdNum,
          email,
          workoutId: id,
          forms: exerciseForms,
          now,
        })
      }

      // === טיפוס ===
      if (workout.containClimbing && routes.length > 0) {
        if (!selectedLocation) {
          showToast('❌ נא לבחור מיקום', 'red')
          return
        }

        // all routes in one insert
        const { error: routesErr } = await supabase.from('ClimbingLog').insert(routes.map(route => ({
          Email: email,
          WorkoutID: id,
          CalendarID: activeCalendarId,
          ClimbType: route.climbType,
          GradeID: route.gradeID,
          RouteName: route.routeName || null,
          LocationID: selectedLocation,
          BoardTypeID: route.climbType === 'Board' ? selectedBoardType : null,
          Attempts: route.attempts || 1,
          Successful: route.successful || false,
          Notes: route.notes?.trim() || null,
          LogDateTime: logDateTime,
          // lead goes (columns from 20261122_climbinglog_lead_goes.sql) — only on lead rows,
          // so boulder/board saves never depend on them
          ...(route.climbType === 'Lead' && route.routeKey ? {
            RouteKey: route.routeKey,
            GoNumber: route.goNumber ?? 1,
            ReachedTop: route.reachedTop ?? route.successful,
            Takes: route.takes ?? (route.successful ? 0 : null),
            HeightPct: route.heightPct ?? null,
          } : {}),
        })))
        if (routesErr) throw routesErr
      }

      // in "all of today's workouts" the next screen says it was saved (a toast would cover its button)
      if (!parseDay(dayParamStr).length) showToast('✅ האימון נשמר בהצלחה!', 'blue')
      clearDraft()
      try { localStorage.removeItem(stepKey) } catch { /* storage unavailable */ }
      const dayItems = parseDay(dayParamStr)
      if (dayItems.length && calendarId) {
        // where the day stands now (another device may have finished one meanwhile)
        const ids = dayItems.map(i => i.calendarId)
        const [{ data: cal }, { data: ws }] = await Promise.all([
          supabase.from('Calendar').select('CalendarID, WorkoutID, Completed, ActualMinutes').in('CalendarID', ids),
          supabase.from('Workouts').select('WorkoutID, Name').in('WorkoutID', [...new Set(dayItems.map(i => i.workoutId))]),
        ])
        const calBy = new Map((cal ?? []).map(c => [c.CalendarID as number, c]))
        const nameBy = new Map((ws ?? []).map(w => [w.WorkoutID as number, w.Name as string]))
        const items = dayItems.map(i => ({
          ...i,
          name: nameBy.get(i.workoutId) ?? `אימון #${i.workoutId}`,
          done: i.calendarId === Number(calendarId) || !!calBy.get(i.calendarId)?.Completed,
          minutes: (calBy.get(i.calendarId)?.ActualMinutes as number | null) ?? (i.calendarId === Number(calendarId) ? Math.round(actualMinutes || 0) || null : null),
        }))
        const here = items.findIndex(i => i.calendarId === Number(calendarId))
        const next = [...items.slice(here + 1), ...items.slice(0, Math.max(0, here))].find(i => !i.done) ?? null
        const emailQ = emailFromQuery ? `&email=${encodeURIComponent(emailFromQuery)}` : ''
        setDayState({
          justSaved: workout.Name,
          items,
          next: next && { name: next.name, href: workoutHref(next, dayParamStr) + emailQ },
        })
      } else {
        setTimeout(() => {
          router.push('/calendar')
        }, 800)
      }
    } catch (err) {
      console.error('❌ שגיאה בשמירה:', err)
      // Show the real reason (DB message + code) so a failed save can be diagnosed from the phone
      const e = err as { message?: string; code?: string; details?: string; hint?: string } | null
      const reason = [e?.message, e?.details, e?.code && `(${e.code})`].filter(Boolean).join(' · ').slice(0, 220)
      showToast(`❌ שגיאה בשמירה${reason ? ': ' + reason : ''} [v1013b]`, 'red', 12000)
      setIsSaving(false) // Only reset on error - on success, redirect will happen
    }
  }

  if (authLoading || loading) {
    return (
      <PageSkeleton variant="detail" label="טוען..." />
    )
  }

  if (!workout) {
    return (
      <div className="flex items-center justify-center min-h-screen">
        <div className="text-lg text-danger">אימון לא נמצא</div>
      </div>
    )
  }

  // ── steps of the flow ───────────────────────────────────────
  // last time of this same appearance (2nd time in the workout ↔ 2nd time last time), else of the 1st
  const lastFor = (ex: { ExerciseID: number; Occurrence?: number }) =>
    lastByExercise[`${ex.ExerciseID}:${ex.Occurrence ?? 1}`] ?? lastByExercise[`${ex.ExerciseID}:1`]
  const lastCount = containsExercises ? exerciseForms.filter(ex => lastFor(ex)).length : 0
  const hasIntro = !isFree && !!(personalNote || workout.Description || workout.WorkoutNotes || workout.WhenToPractice || workout.VideoURL || isFutureWorkout || isPastWorkout || lastCount > 0)
  const flowExercises = containsExercises ? exerciseForms : []
  const firstEx = hasIntro ? 1 : 0

  // One screen per set. A block marked superset goes in rounds (1·set1 → 2·set1 → 3·set1 →
  // 1·set2 …, rest after each round); any other block: all sets of an exercise, then the next one.
  type Slot = { k: number; set: number; count: number; ctx?: string; lastInRound: boolean }
  const setsOf = (ex: any) => Math.max(Number(ex.Sets) || 1, allSets(ex).length)
  const slots: Slot[] = []
  for (let i = 0; i < flowExercises.length;) {
    const b = flowExercises[i].Block ?? 1
    const group: number[] = []
    while (i < flowExercises.length && (flowExercises[i].Block ?? 1) === b) { if (!flowExercises[i].Skipped) group.push(i); i++ }
    if (!group.length) continue
    if (group.length > 1 && group.some(k => flowExercises[k].Superset)) {
      const rounds = Math.max(...group.map(k => setsOf(flowExercises[k])))
      for (let r = 0; r < rounds; r++) {
        const inRound = group.filter(k => setsOf(flowExercises[k]) > r)
        inRound.forEach((k, j) => slots.push({
          k, set: r, count: setsOf(flowExercises[k]),
          ctx: `סופר־סט · סבב ${r + 1} מתוך ${rounds}`, lastInRound: j === inRound.length - 1,
        }))
      }
    } else {
      for (const k of group) {
        const c = setsOf(flowExercises[k])
        for (let r = 0; r < c; r++) slots.push({ k, set: r, count: c, lastInRound: true })
      }
    }
  }
  const slotIndex = (k: number, set: number) => {
    const i = slots.findIndex(sl => sl.k === k && sl.set === set)
    return firstEx + (i >= 0 ? i : Math.max(0, slots.findIndex(sl => sl.k === k)))
  }
  const climbIndex = firstEx + slots.length
  const setStep = (i: number) => {
    setStepRaw(i)
    try { localStorage.setItem(stepKey, String(i)) } catch { /* storage unavailable */ }
    if (i >= firstEx && i < climbIndex) setLastExStep(i) // remember where I was in the exercises
  }
  // a set added on screen (or a new free-session exercise) exists from this render on: go there
  if (pendingSlot && slots.some(sl => sl.k === pendingSlot.k && sl.set === pendingSlot.set)) {
    setPendingSlot(null)
    setStep(slotIndex(pendingSlot.k, pendingSlot.set))
  }
  const totalSteps = firstEx + slots.length + (containsClimbing ? 1 : 0) + 1
  const curIdx = Math.min(step, totalSteps - 1)
  const stepIndex0 = curIdx
  // ✕ on an exercise: clear it, mark it skipped (no screens, nothing saved) and move on
  const skipExercise = (k: number) => {
    const here = stepIndex0 - firstEx
    const next = slots.find((sl, i) => i > here && sl.k !== k)
    setExerciseForms(prev => prev.map((f, i) => {
      if (i !== k) return f
      const cleared: Record<string, any> = { ...f, MoreSets: [], Skipped: true }
      for (const key of SET_KEYS) cleared[key] = null
      return cleared
    }))
    setBackToSummary(false)
    if (next) setPendingSlot({ k: next.k, set: next.set })
    else setStep(firstEx + slots.filter(sl => sl.k !== k).length) // climbing, or the summary
  }
  const unskipExercise = (k: number) => {
    setExerciseForms(prev => prev.map((f, i) => (i === k ? { ...f, Skipped: false } : f)))
    setPendingSlot({ k, set: 0 })
  }
  // the same exercise's values for this set from its previous appearance in this workout
  const earlierFor = (ex: any, set: number) => {
    if ((ex.Occurrence ?? 1) <= 1) return null
    const prev = flowExercises.find(f => f.ExerciseID === ex.ExerciseID && (f.Occurrence ?? 1) === (ex.Occurrence ?? 1) - 1)
    if (!prev) return null
    const ps = allSets(prev)
    const v = ps[set] ?? ps[ps.length - 1]
    return v && setHasValues(v) ? v : null
  }
  // fill every exercise that has history with last time's values (empty fields only), then go to the summary
  const fillFromLast = () => {
    let filled = 0
    setExerciseForms(prev => prev.map(ex => {
      const last = lastFor(ex)
      if (!last) return ex
      const next = { ...ex }
      let changed = false
      for (const k of SET_KEYS) {
        if ((next[k] == null || next[k] === '') && last[k] != null) { next[k] = last[k]; changed = true }
      }
      // sets 2+: only when this entry has none of its own yet
      const lastMore = last.MoreSets ?? []
      if (lastMore.length && !(ex.MoreSets as SetVals[] | undefined)?.length) {
        next.MoreSets = lastMore.map(st => ({ ...st }))
        changed = true
      }
      if (changed) filled++
      return next
    }))
    // the actual time from last time, unless one was already entered
    if (actualMinutes == null && lastActualMinutes != null) setActualMinutes(lastActualMinutes)
    setBackToSummary(false)
    setStepRaw(Number.MAX_SAFE_INTEGER) // clamped to the summary below
    showToast(filled || lastCount ? 'מולא כמו בפעם הקודמת. לחץ על תרגיל כדי לשנות אותו' : 'אין נתונים מהפעם הקודמת', 'blue')
  }
  const addExerciseButton = (
    <button
      type="button"
      onClick={() => setShowPicker(true)}
      className="w-full min-h-12 rounded-xl border border-dashed border-free/60 text-free font-bold inline-flex items-center justify-center gap-2 hover:bg-free/10"
    >
      <LuPlus aria-hidden className="w-5 h-5" />הוספת תרגיל לסשן
    </button>
  )
  const steps: FlowStep[] = []
  if (hasIntro) {
    steps.push({
      key: 'intro', label: 'פתיחה', state: 'neutral',
      content: (
        <IntroStep
          workout={workout}
          personalNote={personalNote}
          dateLine={calendarRow?.StartTime ? formatDate(calendarRow.StartTime) : null}
          dateBadge={isPastWorkout ? { text: 'אימון עבר', tone: 'past' } : isFutureWorkout ? { text: 'אימון עתידי', tone: 'future' } : isTodayWorkout ? { text: 'אימון היום', tone: 'today' } : null}
          onMoveToToday={isFutureWorkout || isPastWorkout ? handleConvertToToday : undefined}
          counts={{ exercises: flowExercises.length, climbing: !!containsClimbing }}
          fillFromLast={lastCount > 0 ? {
            count: lastCount, total: flowExercises.length,
            date: Object.values(lastByExercise).map(l => l.date).find(Boolean) ?? null,
            onFill: fillFromLast,
          } : undefined}
        />
      ),
    })
  }
  slots.forEach((sl, si) => {
    const ex = flowExercises[sl.k]
    const k = sl.k
    const isCurrent = firstEx + si === curIdx
    steps.push({
      key: `ex-${k}-s${sl.set}`, // by position, so swapping to the alternative keeps the screen (and its door turn)
      label: sl.count > 1 ? `${ex.Name} · סט ${sl.set + 1}` : ex.Name,
      state: setHasValues(allSets(ex)[sl.set]) ? 'done' : 'todo',
      content: (
        <>
          <ExerciseStep
            exercise={ex}
            position={{ n: k + 1, of: flowExercises.length }}
            last={lastFor(ex)}
            bests={bestsByExercise[ex.ExerciseID]}
            onRest={startRest}
            onChange={data => handleExerciseChange(k, data)}
            setIndex={sl.set}
            onGoSet={i => setPendingSlot({ k, set: i })}
            register={isCurrent ? fn => { finishRef.current = fn } : undefined}
            context={sl.ctx}
            earlier={earlierFor(ex, sl.set)}
            formCheckHref={formCheckIds.has(ex.ExerciseID) ? `/form-check?exercise=${ex.ExerciseID}${calendarIdNum ? `&calendar=${calendarIdNum}` : ''}` : undefined}
            alt={ex.AltExerciseID && altInfo[ex.AltExerciseID] ? { name: altInfo[ex.AltExerciseID].Name, onSwap: () => swapToAlt(k) } : undefined}
            onStartTimer={ex.IntervalWorkSec || ex.isDuration ? () => {
              timerLastSet.current = null
              // a superset goes one set at a time; otherwise the timer runs the remaining sets in one go
              setTimer({ k, from: sl.set, count: sl.ctx ? 1 : Math.max(1, sl.count - sl.set), kind: ex.IntervalWorkSec ? 'interval' : 'duration' })
            } : undefined}
          />
          {isFree && <div className="px-4 pb-6">{addExerciseButton}</div>}
        </>
      ),
    })
  })
  if (containsClimbing) {
    steps.push({
      key: 'climb', label: 'טיפוס', state: routes.length ? 'done' : 'todo',
      content: (
        <ClimbStep
          routes={routes}
          onRoutesChange={setRoutes}
          boulderGrades={boulderGrades}
          leadGrades={leadGrades}
          boardTypes={boardTypes}
          selectedBoardType={selectedBoardType}
          onBoardTypeChange={setSelectedBoardType}
          locations={locations}
          selectedLocation={selectedLocation}
          onLocationChange={setSelectedLocation}
          onAddLocation={name => { setNewLocationName(name ?? ''); setShowAddLocationModal(true) }}
          defaultGrades={defaultGrades}
          defaultType={defaultClimbType}
        />
      ),
    })
  }
  const missingLocation = !!(workout.containClimbing && routes.length > 0 && !selectedLocation)
  steps.push({
    key: 'summary', label: 'סיכום', state: 'neutral',
    content: (
      <>
      {isFree && <div className="px-4 pt-4">{addExerciseButton}</div>}
      {calendarRow?.Bonus && (
        <div className="px-4 pt-4">
          <p className="rounded-2xl border border-warning/50 bg-warning/15 text-warning font-extrabold px-3.5 py-2.5">
            ⭐ אימון בונוס. הוא לא חובה, אז כל הכבוד שעשית אותו!
          </p>
        </div>
      )}
      <SummaryStep
        rows={flowExercises.map((ex, k) => ({
          key: `${ex.ExerciseID}-${k}`, title: ex.Name, text: ex.Skipped ? null : exerciseSummary(ex), pr: exercisePR(ex, bestsByExercise[ex.ExerciseID]),
          skipped: !!ex.Skipped,
          bonus: !!ex.Bonus,
          onOpen: () => { setBackToSummary(true); if (ex.Skipped) unskipExercise(k); else setStep(slotIndex(k, 0)) },
        }))}
        climbing={containsClimbing ? {
          ...climbSummary(routes, boulderGrades, leadGrades),
          onOpen: () => { setBackToSummary(true); setStep(climbIndex) },
        } : null}
        climberNotes={climberNotes}
        onClimberNotes={setClimberNotes}
        warning={null}
        session={containsClimbing ? {
          locations,
          locationId: selectedLocation,
          locationRequired: routes.length > 0,
          onLocation: setSelectedLocation,
          onAddLocation: (name?: string) => { setNewLocationName(name ?? ''); setShowAddLocationModal(true) },
        } : null}
        actualTime={{
          minutes: actualMinutes,
          auto: autoTime && actualMinutes != null,
          plannedMinutes: workout.EstimatedTotalTime || null,
          onMinutes: v => { setActualMinutes(v); setAutoTime(false) },
        }}
      />
      </>
    ),
  })
  const lastStep = steps.length - 1
  const stepIndex = Math.min(step, lastStep)
  const cur = steps[stepIndex]
  const stepLabel = cur.key === 'intro' ? 'פתיחה'
    : cur.key === 'climb' ? 'טיפוס'
    : cur.key === 'summary' ? 'סיכום'
    : (() => {
      const sl = slots[stepIndex - firstEx]
      if (!sl) return ''
      const ex = flowExercises[sl.k]
      return sl.ctx ? `בלוק ${ex.Block ?? 1} · ${sl.ctx}`
        : `תרגיל ${sl.k + 1} מתוך ${flowExercises.length}${sl.count > 1 ? ` · סט ${sl.set + 1} מתוך ${sl.count}` : ''}`
    })()
  const onSummary = stepIndex === lastStep
  // Default actual time: from opening the workout to reaching the summary. Only for a session
  // done live (5 min – 5 h); a workout logged after the fact takes a minute or two and stays empty.
  // Never overrides a time the trainee typed.
  if (onSummary && startedAt && (actualMinutes == null || autoTime)) {
    const elapsed = Math.round((Date.now() - startedAt) / 60000)
    if (elapsed >= 5 && elapsed <= 300 && elapsed !== actualMinutes) {
      setActualMinutes(elapsed)
      setAutoTime(true)
    }
  }
  const returning = backToSummary && !onSummary
  const primaryLabel = returning ? 'חזרה לסיכום ←' : onSummary
    ? (isSaving ? 'שומר…' : 'סיום ושמירה')
    : cur.key === 'intro' ? 'התחל ←'
    : stepIndex >= firstEx && stepIndex < climbIndex ? 'סיום סט ←'
    : stepIndex === lastStep - 1 ? 'לסיכום ←' : 'הבא ←'

  const timerEx = timer ? flowExercises[timer.k] : null
  const closeTimer = () => {
    if (!timer) return
    const k = timer.k, last = timerLastSet.current
    setTimer(null)
    // go on after the last set the timer saved
    if (last != null) {
      const i = slots.findIndex(sl => sl.k === k && sl.set === last)
      if (i >= 0) setStep(firstEx + i + 1)
    }
  }
  return (
    <>
      {dayState && <DayStepOverlay state={dayState} onFinish={() => router.push('/calendar')} onNext={href => router.push(href)} />}
      {timer && timerEx && timer.kind === 'duration' && (
        <DurationTimer
          plan={{
            name: timerEx.Name,
            target: Number(timerEx.Duration) || 0,
            sets: timer.count,
            single: !!timerEx.IsSingleHand,
            firstSet: timer.from,
            totalSets: setsOf(timerEx),
            setRest: Number(timerEx.Rest) || 0,
          }}
          onSetDone={(runSet, sec, secLeft) => {
            const idx = timer.from + runSet
            timerLastSet.current = idx
            writeSet(timer.k, idx, {
              DurationSec: sec, Completed: true,
              ...(secLeft != null ? { DurationSecLeft: secLeft, CompletedLeft: true } : {}),
            })
          }}
          onClose={closeTimer}
        />
      )}
      {timer && timerEx && timer.kind === 'interval' && (
        <IntervalTimer
          plan={{
            name: timerEx.Name,
            reps: Math.max(1, Number(timerEx.Reps) || 1),
            work: Number(timerEx.IntervalWorkSec) || 7,
            rest: Number(timerEx.IntervalRestSec) || 0,
            sets: timer.count,
            single: !!timerEx.IsSingleHand,
            firstSet: timer.from,
            totalSets: setsOf(timerEx),
            setRest: Number(timerEx.Rest) || 0,
          }}
          onSetDone={(runSet, reps, repsLeft) => {
            const idx = timer.from + runSet
            timerLastSet.current = idx
            writeSet(timer.k, idx, {
              RepsDone: reps, Completed: true,
              ...(repsLeft != null ? { RepsDoneLeft: repsLeft, CompletedLeft: true } : {}),
            })
          }}
          onClose={closeTimer}
        />
      )}
      {showPicker && email && (
        <ExercisePicker
          email={email}
          title="הוספת תרגיל לסשן"
          actionLabel={n => `הוסף ${n === 1 ? 'תרגיל' : `${n} תרגילים`}`}
          onCancel={() => setShowPicker(false)}
          onDone={addFreeExercises}
        />
      )}
      <WorkoutFlow
        title={workout.Name}
        steps={steps}
        index={stepIndex}
        onIndexChange={i => {
          // swiping forward from a set counts as doing it: the greyed suggestion is saved too
          if (i > stepIndex && stepIndex >= firstEx && stepIndex < climbIndex) finishRef.current?.()
          if (i === lastStep) setBackToSummary(false)
          setStep(i)
        }}
        stepLabel={stepLabel}
        primaryLabel={primaryLabel}
        secondaryAction={(() => {
          // skip the exercise on screen: in the bottom bar, where the thumb is (it used to sit by the name)
          const sl = !returning && stepIndex >= firstEx && stepIndex < climbIndex ? slots[stepIndex - firstEx] : null
          return sl ? { label: 'דילוג', icon: <LuX aria-hidden className="w-5 h-5" strokeWidth={2.5} />, onClick: () => skipExercise(sl.k) } : undefined
        })()}
        onPrimary={() => {
          if (onSummary && missingLocation) {
            // no location yet: point at the picker on this screen instead of failing
            const el = document.getElementById('summary-location') as HTMLSelectElement | null
            el?.focus()
            el?.closest('section')?.animate?.([{ transform: 'translateX(0)' }, { transform: 'translateX(-6px)' }, { transform: 'translateX(6px)' }, { transform: 'translateX(0)' }], { duration: 260 })
            return
          }
          if (onSummary) return onComplete()
          if (returning) { setBackToSummary(false); return setStep(lastStep) }
          const sl = stepIndex >= firstEx && stepIndex < climbIndex ? slots[stepIndex - firstEx] : null
          if (sl) {
            // save this set (typed values, or the greyed suggestion); one-hand: right, then left here
            const r = finishRef.current?.() ?? 'next'
            if (r !== 'next') return
            // a bonus set gets a pat on the back
            if (flowExercises[sl.k].Bonus) showToast(sl.set === sl.count - 1 ? '⭐ כל הכבוד! השלמת את הבונוס' : '⭐ סט בונוס נשמר, כל הכבוד!', 'yellow', 2200)
            const restSec = Number(flowExercises[sl.k].Rest) || 0
            // rest after each set, or in a superset only after the round; not before the summary
            if (sl.lastInRound && restSec > 0 && stepIndex + 1 < climbIndex) startRest(restSec)
          }
          setStep(stepIndex + 1)
        }}
        primaryDisabled={onSummary && isSaving}
        primaryTone={onSummary ? 'success' : 'accent'}
        onClose={() => (window.history.length > 1 ? router.back() : router.push('/calendar'))}
        aboveActions={rest ? (
          <RestTimer
            key={rest.total + ':' + rest.endsAt}
            endsAt={rest.endsAt}
            total={rest.total}
            onAdd={sec => setRest(r => r && { endsAt: r.endsAt + sec * 1000, total: r.total + sec })}
            onClose={() => setRest(null)}
          />
        ) : null}
        sections={flowExercises.length > 0 && containsClimbing ? [
          {
            key: 'ex', label: `תרגילים ${flowExercises.filter(e => exerciseSummary(e)).length}/${flowExercises.length}`,
            active: stepIndex >= firstEx && stepIndex < climbIndex,
            onSelect: () => setStep(lastExStep ?? firstEx),
          },
          {
            key: 'climb', label: routes.length ? `טיפוס · ${routes.length}` : 'טיפוס',
            active: cur.key === 'climb',
            onSelect: () => setStep(climbIndex),
          },
        ] : undefined}
      />
      <div>
        {/* Toast Notifications */}
        <AnimatePresence>
          {toast && (
            <motion.div
              initial={{ opacity: 0, y: 20 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: 20 }}
              onClick={() => setToast(null)}
              className={`fixed bottom-24 left-1/2 -translate-x-1/2 w-max max-w-[calc(100vw-32px)] break-words text-center px-6 py-3 rounded-lg shadow-lg text-on-accent text-sm z-[9999] ${
 toast.color === 'blue'
 ? 'bg-accent'
 : toast.color === 'red'
 ? 'bg-danger'
 : toast.color === 'yellow'
 ? 'bg-warning font-extrabold'
 : 'bg-raised'
 }`}
            >
              {toast.text}
            </motion.div>
          )}
        </AnimatePresence>
      </div>

      {/* Add New Location Modal */}
      {showAddLocationModal && (
        <div className="fixed inset-0 bg-black/60 flex items-center justify-center z-[95] p-4">
          <div className="bg-raised border border-line-strong rounded-xl max-w-md w-full p-6" dir="rtl">
            {/* Header */}
            <div className="flex items-center justify-between mb-4">
              <h3 className="text-xl font-bold text-fg">
                <LuMapPin aria-hidden className="inline-block w-[1.1em] h-[1.1em] align-[-0.15em] me-1.5" />הוספת מיקום חדש
              </h3>
              <button
                onClick={() => setShowAddLocationModal(false)}
                disabled={savingLocation}
                className="text-faint hover:text-fg-3 text-2xl"
              >
                ×
              </button>
            </div>

            {/* Info */}
            <div className="mb-4 p-3 bg-accent/15 border border-accent rounded-lg">
              <p className="text-sm text-accent">
                <LuLightbulb aria-hidden className="inline-block w-[1.1em] h-[1.1em] align-[-0.15em] me-1.5" />הוסף מיקום חדש לרשימה. המיקום יהיה זמין לכולם.
              </p>
            </div>

            {/* Name Input */}
            <div className="mb-6">
              <label className="block text-sm font-medium text-fg-2 mb-2">
                שם המיקום *
              </label>
              <input
                type="text"
                value={newLocationName}
                onChange={(e) => setNewLocationName(e.target.value)}
                placeholder="למשל: קיר ספיידרמן"
                className="w-full px-4 py-2 border rounded-lg focus:ring-2 focus:ring-accent"
                disabled={savingLocation}
                autoFocus
                onKeyPress={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault()
                    handleAddLocation()
                  }
                }}
              />
            </div>

            {/* Actions */}
            <div className="flex gap-3">
              <button
                onClick={handleAddLocation}
                disabled={savingLocation || !newLocationName.trim()}
                className="flex-1 py-3 bg-accent text-on-accent rounded-lg hover:bg-accent-hover disabled:opacity-50 disabled:cursor-not-allowed font-medium transition"
              >
                {savingLocation ? <><LuLoaderCircle aria-hidden className="inline-block w-[1.1em] h-[1.1em] align-[-0.15em] animate-spin me-1.5" />שומר...</> : <><LuCircleCheck aria-hidden className="inline-block w-[1.1em] h-[1.1em] align-[-0.15em] me-1.5" />הוסף מיקום</>}
              </button>
              <button
                onClick={() => setShowAddLocationModal(false)}
                disabled={savingLocation}
                className="px-6 py-3 bg-raised text-fg-2 rounded-lg hover:bg-raised/90 transition disabled:opacity-50"
              >
                ביטול
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  )
}