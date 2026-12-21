// app/dashboard/page.tsx - UPDATED: Days back instead of calendar weeks
'use client'

import { useState, useEffect, useRef } from 'react'
import { useAuth } from '@/context/AuthContext'
import { supabase } from '@/lib/supabaseClient'
import TimeRangeSelector from '@/components/dashboard/TimeRangeSelector'
import StatsCards from '@/components/dashboard/StatsCards'
import WellnessChart from '@/components/dashboard/WellnessChart'
import WellnessNotes from '@/components/dashboard/WellnessNotes'
import TrainingNotes from '@/components/dashboard/TrainingNotes'
import DataExport from '@/components/dashboard/DataExport'
import ClimbingVolumeChart from '@/components/dashboard/ClimbingVolumeChart'
import { formatGradeAverage, gradeAverage, gradeScale, GradedClimb, GradeScale, GradeType } from '@/lib/grade-average'
import ExerciseAmountChart from '@/components/dashboard/ExerciseAmountChart'
import MotivationalQuote from '@/components/dashboard/MotivationalQuote'
import WellnessModal from '@/components/dashboard/WellnessModal'
import { subDays, format, startOfWeek, endOfWeek, differenceInWeeks, eachDayOfInterval, eachWeekOfInterval, setHours, setMinutes, setSeconds, isBefore, startOfDay, endOfDay } from 'date-fns'
import { LuLayoutDashboard, LuCalendarDays, LuMountain, LuHeartPulse, LuCircleCheck } from 'react-icons/lu'
import { PageSkeleton } from '@/components/ui/Skeleton'
import TodayWorkouts from '@/components/dashboard/TodayWorkouts'

// WEEK CONFIGURATION - SUNDAY TO SATURDAY (for stats cards only)
const WEEK_STARTS_ON = 0 // 0 = Sunday, 6 = Saturday

export default function DashboardPage() {
  const { currentUser, activeUser } = useAuth()
  
  // Use activeUser if available, otherwise currentUser
  const userToShow = activeUser || currentUser
  
  const [timeRange, setTimeRange] = useState<'10days' | '6weeks' | '12weeks'>('10days') // ✅ CHANGED
  const [wellnessData, setWellnessData] = useState<any[]>([])
  const [climbingData, setClimbingData] = useState<any[]>([])
  const [exerciseData, setExerciseData] = useState<any[]>([])
  const [stats, setStats] = useState({
    completedThisWeek: 0,
    pendingThisWeek: 0,
    missedThisWeek: 0
  })
  const [loading, setLoading] = useState(true)
  
  const [isWellnessModalOpen, setIsWellnessModalOpen] = useState(false)
  const [hasFilledToday, setHasFilledToday] = useState(true)

  useEffect(() => {
    if (userToShow?.Email) {
      checkTodayWellness()
    }
  }, [userToShow?.Email])

  useEffect(() => {
    if (userToShow?.Email) {
      loadAllData()
    }
  }, [userToShow?.Email, timeRange])

  const checkTodayWellness = async () => {
    try {
      const today = format(new Date(), 'yyyy-MM-dd')
      const { data } = await supabase
        .from('WellnessLog')
        .select('WellnessID')
        .eq('Email', userToShow?.Email)
        .eq('Date', today)
        .maybeSingle()

      if (!data) {
        setHasFilledToday(false)
        // Show modal only when viewing own data (not when impersonating)
        if (userToShow?.Email === currentUser?.Email) {
          setIsWellnessModalOpen(true)
        }
      } else {
        setHasFilledToday(true)
      }
    } catch (error) {
      // Error handled silently
    }
  }

  // ✅ CHANGED: Days back from now instead of calendar weeks
  const getDateRange = () => {
    const now = new Date()
    
    let daysBack: number
    if (timeRange === '10days') {
      daysBack = 10
    } else if (timeRange === '6weeks') {
      daysBack = 42 // 6 weeks = 42 days
    } else {
      daysBack = 84 // 12 weeks = 84 days
    }
    
    const start = subDays(now, daysBack)
    // ✨ FIX: Use end of day to include all of today
    const end = endOfDay(now)
    return { start, end }
  }

  const getWeekLabel = (weekStart: Date, now: Date) => {
    const weeksDiff = differenceInWeeks(now, weekStart)
    if (weeksDiff === 0) return 'נוכחי'
    return `-${weeksDiff} week${weeksDiff > 1 ? 's' : ''}`
  }

  const loadAllData = async () => {
    setLoading(true)
    const dateRange = getDateRange()
    
    await Promise.all([
      loadWellnessData(dateRange),
      loadClimbingData(dateRange),
      loadExerciseData(dateRange),
      loadCalendarStats()
    ])
    
    setLoading(false)
  }

  // ✅ Stats cards still use calendar week (Sunday-Saturday)
  const loadCalendarStats = async () => {
    try {
      const now = new Date()
      
      let weekStart = startOfWeek(now, { weekStartsOn: WEEK_STARTS_ON })
      let weekEnd = endOfWeek(now, { weekStartsOn: WEEK_STARTS_ON })
      
      weekStart = setHours(setMinutes(setSeconds(weekStart, 0), 0), 0)
      weekEnd = setHours(setMinutes(setSeconds(weekEnd, 59), 59), 23)

      const { data: workouts, error } = await supabase
        .from('Calendar')
        .select('*')
        .eq('Email', userToShow?.Email)
        .gte('StartTime', weekStart.toISOString())
        .lte('StartTime', weekEnd.toISOString())

      if (error) return

      const completed: typeof workouts = []
      const pending: typeof workouts = []
      const missed: typeof workouts = []

      // ✨ FIX: Compare dates only, not times
      const todayStart = startOfDay(now)

      workouts?.forEach(w => {
        const workoutTime = new Date(w.StartTime)
        const workoutDay = startOfDay(workoutTime)
        
        if (w.Completed === true) {
          completed.push(w)
        } else if (w.Bonus) {
          // a bonus workout not done is neither missed nor pending
        } else {
          // ✨ Compare day-to-day: if workout day is BEFORE today (not including today)
          if (isBefore(workoutDay, todayStart)) {
            missed.push(w)
          } else {
            pending.push(w)
          }
        }
      })

      setStats({
        completedThisWeek: completed.length,
        pendingThisWeek: pending.length,
        missedThisWeek: missed.length
      })
    } catch (error) {
      // Error handled silently
    }
  }

  const loadWellnessData = async ({ start, end }: { start: Date, end: Date }) => {
    try {
      const { data, error } = await supabase
        .from('WellnessLog')
        .select('*')
        .eq('Email', userToShow?.Email)
        .gte('Date', format(start, 'yyyy-MM-dd'))
        .lte('Date', format(end, 'yyyy-MM-dd'))
        .order('Date')
      
      if (error) return
      
      const dataMap = new Map()
      data?.forEach(log => {
        const dateKey = format(new Date(log.Date), 'dd/MM')
        dataMap.set(dateKey, {
          sleep: log.SleepHours || 0,
          energy: log.VitalityLevel || 0,
          soreness: log.PainLevel || 0
        })
      })
      
      const allDays = eachDayOfInterval({ start, end })
      const chartData = allDays.map(day => {
        const dateKey = format(day, 'dd/MM')
        const existingData = dataMap.get(dateKey)
        
        return {
          date: dateKey,
          sleep: existingData?.sleep || 0,
          energy: existingData ? (existingData.energy ?? null) : null,
          soreness: existingData ? (existingData.soreness ?? null) : null,
        }
      })
      
      setWellnessData(chartData)
    } catch (error) {
      setWellnessData([])
    }
  }

  const gradeScaleP = useRef<Promise<GradeScale> | null>(null)
  const loadGradeScale = () => {
    gradeScaleP.current ??= Promise.all([
      supabase.from('BoulderGrades').select('BoulderGradeID, VGrade'),
      supabase.from('LeadGrades').select('LeadGradeID, FrenchGrade'),
    ]).then(([b, l]) => gradeScale(b.data ?? [], l.data ?? []))
    return gradeScaleP.current
  }

  const loadClimbingData = async ({ start, end }: { start: Date, end: Date }) => {
    try {
      const [{ data, error }, scale] = await Promise.all([
        supabase
          .from('ClimbingLog')
          .select('LogDateTime, ClimbType, VolumeScore, GradeID, Attempts')
          .eq('Email', userToShow?.Email)
          .is('DatePrecision', null)
          .gte('LogDateTime', start.toISOString())
          .lte('LogDateTime', end.toISOString())
          .order('LogDateTime'),
        loadGradeScale(),
      ])

      if (error) return

      // Always group by days for 10 days, by weeks for longer periods
      const groupByDays = timeRange === '10days'
      const now = new Date()
      const keyOf = (d: Date) => groupByDays
        ? format(d, 'dd/MM')
        : format(startOfWeek(d, { weekStartsOn: WEEK_STARTS_ON }), 'yyyy-MM-dd')

      type Bucket = { lead: number; board: number; boulder: number; ids: Record<GradeType, GradedClimb[]> }
      const buckets = new Map<string, Bucket>()
      data?.forEach(log => {
        const k = keyOf(new Date(log.LogDateTime))
        if (!buckets.has(k)) buckets.set(k, { lead: 0, board: 0, boulder: 0, ids: { Lead: [], Board: [], Boulder: [] } })
        const b = buckets.get(k)!
        const volume = log.VolumeScore || 0
        const t = log.ClimbType as GradeType
        if (t === 'Lead') b.lead += volume
        else if (t === 'Board') b.board += volume
        else if (t === 'Boulder') b.boulder += volume
        if (b.ids[t] && log.GradeID != null) b.ids[t].push({ GradeID: log.GradeID, Attempts: log.Attempts })
      })

      const row = (label: string, k: string) => {
        const b = buckets.get(k)
        const avg = (t: GradeType) => (b ? gradeAverage(scale, t, b.ids[t]) : null)
        const [bo, bd, ld] = [avg('Boulder'), avg('Board'), avg('Lead')]
        return {
          date: label,
          lead: b?.lead ?? 0, board: b?.board ?? 0, boulder: b?.boulder ?? 0,
          boulderAvg: bo, boardAvg: bd, leadAvg: ld,
          boulderCount: b?.ids.Boulder.length ?? 0, boardCount: b?.ids.Board.length ?? 0, leadCount: b?.ids.Lead.length ?? 0,
          boulderAvgText: formatGradeAverage(scale, 'Boulder', bo),
          boardAvgText: formatGradeAverage(scale, 'Board', bd),
          leadAvgText: formatGradeAverage(scale, 'Lead', ld),
        }
      }

      const chartData = groupByDays
        ? eachDayOfInterval({ start, end }).map(day => row(format(day, 'dd/MM'), format(day, 'dd/MM')))
        : eachWeekOfInterval({ start, end }, { weekStartsOn: WEEK_STARTS_ON })
            .map(ws => row(getWeekLabel(ws, now), format(ws, 'yyyy-MM-dd')))

      setClimbingData(chartData)
    } catch (error) {
      setClimbingData([])
    }
  }

  const loadExerciseData = async ({ start, end }: { start: Date, end: Date }) => {
    try {
      const { data, error } = await supabase
        .from('Calendar')
        .select('StartTime')
        .eq('Email', userToShow?.Email)
        .eq('Completed', true)
        .gte('StartTime', start.toISOString())
        .lte('StartTime', end.toISOString())
        .order('StartTime')

      if (error) return

      const groupByDays = timeRange === '10days'
      const now = new Date()

      if (groupByDays) {
        const countMap = new Map<string, number>()
        data?.forEach(w => {
          const dateKey = format(new Date(w.StartTime), 'dd/MM')
          countMap.set(dateKey, (countMap.get(dateKey) || 0) + 1)
        })
        const allDays = eachDayOfInterval({ start, end })
        setExerciseData(allDays.map(day => ({
          date: format(day, 'dd/MM'),
          count: countMap.get(format(day, 'dd/MM')) || 0,
        })))
      } else {
        const countMap = new Map<string, { count: number, weekStart: Date }>()
        data?.forEach(w => {
          const weekStart = startOfWeek(new Date(w.StartTime), { weekStartsOn: WEEK_STARTS_ON })
          const weekKey = format(weekStart, 'yyyy-MM-dd')
          if (!countMap.has(weekKey)) countMap.set(weekKey, { count: 0, weekStart })
          countMap.get(weekKey)!.count += 1
        })
        const allWeeks = eachWeekOfInterval({ start, end }, { weekStartsOn: WEEK_STARTS_ON })
        setExerciseData(allWeeks.map(weekStart => {
          const weekKey = format(weekStart, 'yyyy-MM-dd')
          return {
            date: getWeekLabel(weekStart, now),
            count: countMap.get(weekKey)?.count || 0,
          }
        }))
      }
    } catch (error) {
      setExerciseData([])
    }
  }

  const handleWellnessSave = () => {
    setHasFilledToday(true)
    loadAllData()
  }

  if (loading) {
    return (
      <PageSkeleton variant="dashboard" label="טוען Dashboard..." />
    )
  }

  return (
    <div dir="rtl" className="min-h-screen bg-surface pb-20">
      <div className="bg-surface border-b">
        <div className="max-w-4xl mx-auto px-4 py-6">
          <div className="flex justify-between items-center mb-4">
            <h1 className="text-3xl font-bold text-fg inline-flex items-center gap-2">
              <LuLayoutDashboard aria-hidden className="w-7 h-7 shrink-0 text-accent" />Dashboard - {userToShow?.Name}
            </h1>
            
            {/* Show wellness button only when viewing own data */}
            {userToShow?.Email === currentUser?.Email && (
              <button
                onClick={() => setIsWellnessModalOpen(true)}
                className="flex items-center gap-2 bg-success hover:bg-success/90 text-on-accent px-4 py-2 rounded-lg font-medium transition-colors"
              >
                <span className="text-xl">+</span>
                <span>Wellness</span>
              </button>
            )}
          </div>
          
          {/* today's workouts at the top; the range filter sits with the charts it controls */}
          <TodayWorkouts email={userToShow?.Email} />
        </div>
      </div>

      <div className="max-w-4xl mx-auto px-4 py-6 space-y-6">
        <div>
          <TimeRangeSelector 
            selected={timeRange} 
            onChange={setTimeRange} 
          />
          <p className="text-sm text-fg-3 mt-2 flex items-center justify-center gap-1.5">
            <LuCalendarDays aria-hidden className="w-4 h-4 shrink-0" />{timeRange === '10days' ? 'תצוגה לפי ימים' : 'תצוגה לפי שבועות'}
          </p>
        </div>
        <StatsCards stats={stats} />

        <div className="bg-surface rounded-xl border p-6">
          <h2 className="text-xl font-bold text-fg mb-2 flex items-center gap-2">
            <LuMountain aria-hidden className="w-5 h-5 shrink-0 text-accent" />Climbing Volume
          </h2>
          <p className="text-xs text-muted mb-4 flex flex-wrap items-center gap-x-4 gap-y-1">
            <span className="inline-flex items-center gap-1.5"><span className="w-2.5 h-2.5 rounded-full bg-info" />הובלה</span>
            <span className="inline-flex items-center gap-1.5"><span className="w-2.5 h-2.5 rounded-full bg-warning" />בורד</span>
            <span className="inline-flex items-center gap-1.5"><span className="w-2.5 h-2.5 rounded-full bg-accent" />בולדר</span>
          </p>
          <ClimbingVolumeChart data={climbingData} />
        </div>

        <div className="bg-surface rounded-xl border p-6">
          <div className="flex items-start justify-between mb-4" dir="rtl">
            <h2 className="text-xl font-bold text-fg inline-flex items-center gap-2"><LuHeartPulse aria-hidden className="w-5 h-5 shrink-0 text-accent" />Wellness</h2>
            <div className="grid grid-cols-2 gap-x-4 gap-y-0.5 text-xs text-muted text-right">
              <span className="font-semibold text-danger col-span-1">🤕 כאב</span>
              <span className="font-semibold text-success col-span-1">⚡ אנרגיה</span>
              <span>0 — ללא כאב 🟢</span>
              <span>0 — אין כוח לכלום 😴</span>
              <span>1 — כאב קל, להתאמן 🟡</span>
              <span>1 — תנועה קלה 🐢</span>
              <span>2 — בינוני, התאוששות 🟠</span>
              <span>2 — אימון משמעותי 💪</span>
              <span>3 — חזק, לטפל ולנוח 🔴</span>
              <span>3 — לפרק את הקיר! 🔥</span>
            </div>
          </div>
          <WellnessChart data={wellnessData} />
          {userToShow?.Email && <WellnessNotes email={userToShow.Email} />}
          {userToShow?.Email && <TrainingNotes email={userToShow.Email} />}
        </div>

        <div className="bg-surface rounded-xl border p-6">
          <h2 className="text-xl font-bold text-fg mb-4 flex items-center gap-2">
            <LuCircleCheck aria-hidden className="w-5 h-5 shrink-0 text-accent" />אימונים שבוצעו
          </h2>
          <ExerciseAmountChart data={exerciseData} />
        </div>

        {userToShow?.Email && <DataExport email={userToShow.Email} name={userToShow.Name || userToShow.Email} />}

        <MotivationalQuote />
      </div>

      {/* Show wellness modal only when viewing own data */}
      {userToShow?.Email === currentUser?.Email && (
        <WellnessModal
          isOpen={isWellnessModalOpen}
          onClose={() => setIsWellnessModalOpen(false)}
          currentUser={currentUser}
          onSave={handleWellnessSave}
        />
      )}
    </div>
  )
}