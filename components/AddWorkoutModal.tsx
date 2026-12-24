'use client'

import { useState, useEffect, useRef } from 'react'
import { motion, AnimatePresence } from 'framer-motion'
import { supabase } from '@/lib/supabaseClient'
import moment from 'moment-timezone'
import { LuCalendarDays, LuClipboardList, LuPin, LuPlus, LuSparkles, LuTrash2, LuTrophy, LuX } from 'react-icons/lu'
import { getEventWorkoutId } from '@/lib/special-event-client'

interface Workout {
  id: number
  name: string
  category?: string
}

interface AddWorkoutModalProps {
  isOpen: boolean
  onClose: () => void
  onSuccess: () => void
  email: string
  availableWorkouts: Workout[]
  initialDate?: Date
}

export default function AddWorkoutModal({
  isOpen,
  onClose,
  onSuccess,
  email,
  availableWorkouts,
  initialDate,
}: AddWorkoutModalProps) {
  const [selectedDate, setSelectedDate] = useState<string>('')
  const [selectedWorkoutIds, setSelectedWorkoutIds] = useState<number[]>([])
  const [selectedTime, setSelectedTime] = useState<'morning' | 'afternoon' | 'evening'>('morning')
  const [isSubmitting, setIsSubmitting] = useState(false)
  const [isLoadingExisting, setIsLoadingExisting] = useState(false)
  const [orderedWorkouts, setOrderedWorkouts] = useState<{id: number, name: string}[]>([])
  const [draggedId, setDraggedId] = useState<number | null>(null)
  const draggedIdRef = useRef<number | null>(null)
  const dragOrderRef = useRef<{id: number, name: string}[]>([])
  // workoutId → calendarId for entries already saved on this day
  const [existingCalendarMap, setExistingCalendarMap] = useState<Map<number, number>>(new Map())
  // a special event (competition, trip...) to mark on this day: its own name and description
  const [eventWorkoutId, setEventWorkoutId] = useState<number | null>(null)
  const [eventOpen, setEventOpen] = useState(false)
  const [eventName, setEventName] = useState('')
  const [eventDesc, setEventDesc] = useState('')
  const hasEvent = eventOpen && eventName.trim().length > 0
  useEffect(() => { if (isOpen) getEventWorkoutId().then(setEventWorkoutId) }, [isOpen])

  const loadExistingForDate = async (dateStr: string) => {
    if (!dateStr || !email) return
    setIsLoadingExisting(true)
    try {
      const base = moment.tz(dateStr, 'Asia/Jerusalem')
      const dayStart = base.clone().startOf('day').toISOString()
      const dayEnd = base.clone().endOf('day').toISOString()

      const { data, error } = await supabase
        .from('Calendar')
        .select('CalendarID, WorkoutID, Order')
        .eq('Email', email)
        .gte('StartTime', dayStart)
        .lte('StartTime', dayEnd)
        .order('Order', { ascending: true })

      if (error || !data || data.length === 0) {
        setExistingCalendarMap(new Map())
        setSelectedWorkoutIds([])
        setOrderedWorkouts([])
        return
      }

      const calMap = new Map<number, number>()
      const ids: number[] = []
      const ordered: { id: number; name: string }[] = []

      for (const row of data) {
        const evId = await getEventWorkoutId()
        if (evId != null && row.WorkoutID === evId) continue
        calMap.set(row.WorkoutID, row.CalendarID)
        ids.push(row.WorkoutID)
        const workout = availableWorkouts.find(w => w.id === row.WorkoutID)
        ordered.push({ id: row.WorkoutID, name: workout?.name || `אימון #${row.WorkoutID}` })
      }

      setExistingCalendarMap(calMap)
      setSelectedWorkoutIds(ids)
      setOrderedWorkouts(ordered)
    } finally {
      setIsLoadingExisting(false)
    }
  }

  // Initialize when modal opens
  useEffect(() => {
    if (isOpen) {
      const dateToUse = initialDate || new Date()
      const dateStr = moment(dateToUse).format('YYYY-MM-DD')
      setSelectedDate(dateStr)
      setSelectedTime('morning')
      setDraggedId(null)
      setEventOpen(false); setEventName(''); setEventDesc('')
      loadExistingForDate(dateStr)
    }
  }, [isOpen, initialDate])

  // Reload when user picks a different date
  const handleDateChange = (dateStr: string) => {
    setSelectedDate(dateStr)
    setExistingCalendarMap(new Map())
    setSelectedWorkoutIds([])
    setOrderedWorkouts([])
    loadExistingForDate(dateStr)
  }

  const toggleWorkoutSelection = (workoutId: number) => {
    setSelectedWorkoutIds(prev => {
      if (prev.includes(workoutId)) return prev.filter(id => id !== workoutId)
      return [...prev, workoutId]
    })
    setOrderedWorkouts(prev => {
      const exists = prev.some(w => w.id === workoutId)
      if (exists) return prev.filter(w => w.id !== workoutId)
      const workout = availableWorkouts.find(w => w.id === workoutId)
      return [...prev, { id: workoutId, name: workout?.name || '' }]
    })
  }

  const handleDragStart = (id: number) => {
    draggedIdRef.current = id
    dragOrderRef.current = [...orderedWorkouts]
    setDraggedId(id)
  }

  const handleDragOver = (e: React.DragEvent) => e.preventDefault()

  const handleDragEnter = (targetId: number) => {
    const sourceId = draggedIdRef.current
    if (sourceId === null || sourceId === targetId) return
    const current = dragOrderRef.current
    const from = current.findIndex(w => w.id === sourceId)
    const to = current.findIndex(w => w.id === targetId)
    if (from === -1 || to === -1) return
    const next = [...current]
    const [item] = next.splice(from, 1)
    next.splice(to, 0, item)
    dragOrderRef.current = next
    setOrderedWorkouts(next)
  }

  const handleDragEnd = () => {
    draggedIdRef.current = null
    setDraggedId(null)
  }

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()

    if (!selectedDate || (selectedWorkoutIds.length === 0 && !hasEvent)) {
      alert('אנא בחר תאריך ולפחות אימון אחד או אירוע')
      return
    }

    setIsSubmitting(true)

    try {
      const baseDate = moment.tz(selectedDate, 'Asia/Jerusalem')
      let hour = 9
      if (selectedTime === 'afternoon') hour = 14
      else if (selectedTime === 'evening') hour = 18

      // Fetch durations for all ordered workouts (needed for StartTime/EndTime sync)
      const allWorkoutIds = orderedWorkouts.map(w => w.id)
      let durationMap = new Map<number, number>()
      if (allWorkoutIds.length > 0) {
        const { data: workoutsData, error: workoutsError } = await supabase
          .from('Workouts')
          .select('WorkoutID, EstimatedTotalTime')
          .in('WorkoutID', allWorkoutIds)

        if (workoutsError) {
          console.error('Error fetching workout durations:', workoutsError)
          alert('שגיאה בטעינת פרטי אימונים')
          setIsSubmitting(false)
          return
        }
        durationMap = new Map(
          (workoutsData || []).map(w => [w.WorkoutID, w.EstimatedTotalTime ?? 0])
        )
      }

      // Split into updates (existing) and inserts (new), preserving full orderedWorkouts order
      // StartTime encodes Order via minute offset (hour:00, hour:01, hour:02...) so
      // StartTime sort always matches the intended Order — no display logic change needed.
      const updates: { calendarId: number; order: number; startTime: Date; endTime: Date }[] = []
      const inserts: object[] = []

      orderedWorkouts.forEach((workout, index) => {
        const order = index + 1
        const startTime = baseDate.clone().hour(hour).minute(index).second(0).toDate()
        const durationMinutes = durationMap.get(workout.id) ?? 0
        const endTime = moment(startTime).add(durationMinutes, 'minutes').toDate()
        const calendarId = existingCalendarMap.get(workout.id)

        if (calendarId !== undefined) {
          updates.push({ calendarId, order, startTime, endTime })
        } else {
          inserts.push({
            Email: email,
            WorkoutID: workout.id,
            StartTime: startTime,
            EndTime: endTime,
            Completed: false,
            Deloading: false,
            Color: '#3b82f6',
            Order: order,
          })
        }
      })

      // Also delete entries for workouts that were deselected (existed before but removed)
      const deselectedCalendarIds: number[] = []
      for (const [workoutId, calendarId] of existingCalendarMap.entries()) {
        if (!selectedWorkoutIds.includes(workoutId)) {
          deselectedCalendarIds.push(calendarId)
        }
      }

      const ops: PromiseLike<any>[] = []

      if (deselectedCalendarIds.length > 0) {
        ops.push(
          supabase
            .from('Calendar')
            .delete()
            .in('CalendarID', deselectedCalendarIds)
            .then()
        )
      }

      for (const upd of updates) {
        ops.push(
          supabase
            .from('Calendar')
            .update({ Order: upd.order, StartTime: upd.startTime, EndTime: upd.endTime })
            .eq('CalendarID', upd.calendarId)
            .then()
        )
      }

      if (hasEvent && eventWorkoutId != null) {
        const startTime = baseDate.clone().hour(hour).minute(orderedWorkouts.length).second(0).toDate()
        inserts.push({
          Email: email,
          WorkoutID: eventWorkoutId,
          StartTime: startTime,
          EndTime: startTime,
          Completed: false,
          Deloading: false,
          Color: '#D9609A',
          Order: orderedWorkouts.length + 1,
          EventName: eventName.trim(),
          EventDescription: eventDesc.trim() || null,
        })
      }

      if (inserts.length > 0) {
        ops.push(supabase.from('Calendar').insert(inserts).then())
      }

      const results = await Promise.all(ops)
      const failed = results.find(r => r.error)
      if (failed?.error) {
        console.error('Error saving workouts:', failed.error)
        alert(`שגיאה בשמירת אימונים: ${failed.error.message}`)
      } else {
        onSuccess()
        onClose()
      }
    } catch (err) {
      console.error('Unexpected error:', err)
      alert('שגיאה בשמירת אימונים')
    } finally {
      setIsSubmitting(false)
    }
  }

  const getCategoryEmoji = (category?: string) => {
    if (!category) return '🏋️'
    const lower = category.toLowerCase()
    if (lower.includes('strength') || lower.includes('כוח')) return '💪'
    if (lower.includes('endurance') || lower.includes('סיבולת')) return '🏃'
    if (lower.includes('technique') || lower.includes('טכניקה')) return '🧗'
    if (lower.includes('flexibility') || lower.includes('גמישות')) return '🤸'
    return '🏋️'
  }

  const isExistingWorkout = (id: number) => existingCalendarMap.has(id)

  return (
    <AnimatePresence>
      {isOpen && (
        <>
          {/* Backdrop */}
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={onClose}
            className="fixed inset-0 bg-black/60 z-[60]"
          />

          {/* Modal */}
          <div className="fixed inset-0 z-[60] flex items-center justify-center p-4">
            <motion.div
              initial={{ opacity: 0, scale: 0.9, y: 20 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.9, y: 20 }}
              transition={{ type: 'spring', duration: 0.3 }}
              className="bg-raised border border-line-strong rounded-2xl w-full max-w-md flex flex-col"
              style={{ maxHeight: 'calc(100vh - 2rem)' }}
              dir="rtl"
            >
              {/* Header — fixed */}
              <div className="flex-shrink-0 px-6 py-4 rounded-t-2xl bg-surface border border-line">
                <h2 className="text-2xl font-bold text-fg text-center">
                  <LuPlus aria-hidden className="inline-block w-[1.1em] h-[1.1em] align-[-0.15em] me-1.5" />הוספת אימונים ללוח
                </h2>
              </div>

              {/* Scrollable content */}
              <form onSubmit={handleSubmit} className="flex flex-col flex-1 overflow-hidden">
                <div className="overflow-y-auto flex-1 p-6 space-y-6">

                  {/* Step 1: Date Picker */}
                  <div>
                    <label className="block text-sm font-semibold text-fg-2 mb-2">
                      <LuCalendarDays aria-hidden className="inline-block w-[1.1em] h-[1.1em] align-[-0.15em] me-1.5" />תאריך אימון
                    </label>
                    <input
                      type="date"
                      value={selectedDate}
                      onChange={(e) => handleDateChange(e.target.value)}
                      className="w-full px-4 py-3 border border-line rounded-lg focus:ring-2 focus:ring-accent focus:border-transparent transition-all"
                      required
                    />
                    {isLoadingExisting && (
                      <div className="mt-2 text-xs text-faint text-center">טוען אימונים קיימים...</div>
                    )}
                    {!isLoadingExisting && existingCalendarMap.size > 0 && (
                      <div className="mt-2 text-xs text-accent text-center">
                        נמצאו {existingCalendarMap.size} אימונים קיימים ביום זה
                      </div>
                    )}
                  </div>

                  {/* Step 2: Time Selector */}
                  <div>
                    <label className="block text-sm font-semibold text-fg-2 mb-2">
                      🕐 זמן אימון (יחול על אימונים חדשים בלבד)
                    </label>
                    <div className="grid grid-cols-3 gap-2">
                      <button
                        type="button"
                        onClick={() => setSelectedTime('morning')}
                        className={`py-3 px-4 rounded-lg border-2 transition-all ${
 selectedTime === 'morning'
 ? 'border-accent bg-accent/15 text-accent'
 : 'border-line hover:border-accent/90'
 }`}
                      >
                        <div className="text-2xl mb-1">🌅</div>
                        <div className="text-sm font-medium">בוקר</div>
                        <div className="text-xs text-muted">09:00</div>
                      </button>
                      <button
                        type="button"
                        onClick={() => setSelectedTime('afternoon')}
                        className={`py-3 px-4 rounded-lg border-2 transition-all ${
 selectedTime === 'afternoon'
 ? 'border-accent bg-accent/15 text-accent'
 : 'border-line hover:border-accent/90'
 }`}
                      >
                        <div className="text-2xl mb-1">☀️</div>
                        <div className="text-sm font-medium">צהריים</div>
                        <div className="text-xs text-muted">14:00</div>
                      </button>
                      <button
                        type="button"
                        onClick={() => setSelectedTime('evening')}
                        className={`py-3 px-4 rounded-lg border-2 transition-all ${
 selectedTime === 'evening'
 ? 'border-accent bg-accent/15 text-accent'
 : 'border-line hover:border-accent/90'
 }`}
                      >
                        <div className="text-2xl mb-1">🌙</div>
                        <div className="text-sm font-medium">ערב</div>
                        <div className="text-xs text-muted">18:00</div>
                      </button>
                    </div>
                  </div>

                  {/* Special event (competition, trip...) */}
                  {eventWorkoutId != null && (eventOpen ? (
                    <div className="rounded-xl border-2 border-event/60 bg-event/10 p-3 space-y-2">
                      <div className="flex items-center justify-between">
                        <span className="text-sm font-bold text-event inline-flex items-center gap-1.5">
                          <LuTrophy aria-hidden className="w-4 h-4" />אירוע מיוחד
                        </span>
                        <button type="button" onClick={() => { setEventOpen(false); setEventName(''); setEventDesc('') }}
                          aria-label="בלי אירוע" className="p-1 rounded-md text-muted hover:text-fg">
                          <LuX aria-hidden className="w-4 h-4" />
                        </button>
                      </div>
                      <input value={eventName} onChange={e => setEventName(e.target.value)} autoFocus maxLength={80}
                        placeholder="שם האירוע, למשל: תחרות בולדר בירושלים"
                        className="w-full px-3 py-2.5 border border-line rounded-lg bg-surface text-fg" />
                      <textarea value={eventDesc} onChange={e => setEventDesc(e.target.value)} rows={2} maxLength={500}
                        placeholder="תיאור (לא חובה): מיקום, שעה, מטרות..."
                        className="w-full px-3 py-2 border border-line rounded-lg bg-surface text-fg text-sm resize-y" />
                    </div>
                  ) : (
                    <button type="button" onClick={() => setEventOpen(true)}
                      className="w-full py-3 rounded-xl border-2 border-dashed border-event/60 text-event font-semibold inline-flex items-center justify-center gap-2 hover:bg-event/10 transition-colors">
                      <LuTrophy aria-hidden className="w-4 h-4" />סימון אירוע מיוחד (תחרות, טריפ...)
                    </button>
                  ))}

                  {/* Step 3: Multi-Workout Selector */}
                  <div>
                    <label className="block text-sm font-semibold text-fg-2 mb-2">
                      🏋️ בחר אימונים (ניתן לבחור כמה שרוצים)
                    </label>
                    <div className="space-y-2 border border-line rounded-lg p-2">
                      {availableWorkouts.length === 0 ? (
                        <div className="text-center py-4 text-muted">
                          אין אימונים זמינים
                        </div>
                      ) : (
                        availableWorkouts.map((workout) => {
                          const isSelected = selectedWorkoutIds.includes(workout.id)
                          const isExisting = isExistingWorkout(workout.id)
                          return (
                            <button
                              key={workout.id}
                              type="button"
                              onClick={() => toggleWorkoutSelection(workout.id)}
                              className={`w-full text-right px-4 py-3 rounded-lg border-2 transition-all ${
 isSelected
 ? isExisting
 ? 'border-success bg-success text-on-accent'
 : 'border-accent bg-accent text-on-accent'
 : 'border-line bg-surface hover:border-accent/90 hover:bg-surface/90'
 }`}
                            >
                              <div className="flex items-center justify-between">
                                <div className="flex items-center gap-2">
                                  <span className="font-medium">{workout.name}</span>
                                  {isExisting && isSelected && (
                                    <span className="text-xs bg-black/20 px-1.5 py-0.5 rounded">קיים</span>
                                  )}
                                </div>
                                <span className="text-2xl">{getCategoryEmoji(workout.category)}</span>
                              </div>
                              {workout.category && (
                                <div className={`text-sm mt-1 ${isSelected ? 'text-on-accent/80' : 'text-muted'}`}>
                                  {workout.category}
                                </div>
                              )}
                            </button>
                          )
                        })
                      )}
                    </div>

                    {/* Counter */}
                    {selectedWorkoutIds.length > 0 && (
                      <div className="mt-3 text-center flex gap-2 justify-center flex-wrap">
                        {existingCalendarMap.size > 0 && (
                          <span className="inline-flex items-center gap-1 px-3 py-1.5 bg-success/15 text-success rounded-lg text-sm font-medium">
                            <span><LuPin aria-hidden className="inline-block w-[1.1em] h-[1.1em] align-[-0.15em]" /></span>
                            <span>{[...existingCalendarMap.keys()].filter(id => selectedWorkoutIds.includes(id)).length} קיימים</span>
                          </span>
                        )}
                        {selectedWorkoutIds.filter(id => !existingCalendarMap.has(id)).length > 0 && (
                          <span className="inline-flex items-center gap-1 px-3 py-1.5 bg-accent/15 text-accent rounded-lg text-sm font-medium">
                            <span><LuSparkles aria-hidden className="inline-block w-[1.1em] h-[1.1em] align-[-0.15em]" /></span>
                            <span>{selectedWorkoutIds.filter(id => !existingCalendarMap.has(id)).length} חדשים</span>
                          </span>
                        )}
                        {[...existingCalendarMap.keys()].filter(id => !selectedWorkoutIds.includes(id)).length > 0 && (
                          <span className="inline-flex items-center gap-1 px-3 py-1.5 bg-danger/15 text-danger rounded-lg text-sm font-medium">
                            <span><LuTrash2 aria-hidden className="inline-block w-[1.1em] h-[1.1em] align-[-0.15em]" /></span>
                            <span>{[...existingCalendarMap.keys()].filter(id => !selectedWorkoutIds.includes(id)).length} יוסרו</span>
                          </span>
                        )}
                      </div>
                    )}
                  </div>

                  {/* Step 4: Day Order */}
                  <div>
                    <label className="block text-sm font-semibold text-fg-2 mb-2">
                      <LuClipboardList aria-hidden className="inline-block w-[1.1em] h-[1.1em] align-[-0.15em] me-1.5" />סדר ביום — אפשר לגרור לשינוי
                    </label>
                    {orderedWorkouts.length === 0 ? (
                      <div className="text-center py-5 text-sm text-faint border-2 border-dashed border-line rounded-lg">
                        בחר אימונים למעלה כדי לראות את הסדר
                      </div>
                    ) : (
                      <div className="space-y-2">
                        {orderedWorkouts.map((workout, index) => (
                          <div
                            key={workout.id}
                            draggable
                            onDragStart={() => handleDragStart(workout.id)}
                            onDragOver={handleDragOver}
                            onDragEnter={() => handleDragEnter(workout.id)}
                            onDragEnd={handleDragEnd}
                            className={`flex items-center gap-3 px-4 py-3 border-2 rounded-lg select-none transition-all ${
 draggedId === workout.id
 ? 'border-accent bg-accent/15 opacity-60'
 : 'border-line bg-surface cursor-grab active:cursor-grabbing'
 }`}
                          >
                            <span className="text-faint text-xl leading-none">≡</span>
                            <span className="text-accent font-bold text-sm w-6">{index + 1}.</span>
                            <span className="font-medium text-fg flex-1">{workout.name}</span>
                            {isExistingWorkout(workout.id) && (
                              <span className="text-xs text-success font-medium"><LuPin aria-hidden className="inline-block w-[1.1em] h-[1.1em] align-[-0.15em]" /></span>
                            )}
                          </div>
                        ))}
                      </div>
                    )}
                  </div>

                </div>

                {/* Actions — fixed at bottom */}
                <div className="flex-shrink-0 flex gap-3 px-6 py-4 border-t border-line">
                  <button
                    type="button"
                    onClick={onClose}
                    disabled={isSubmitting}
                    className="flex-1 px-6 py-3 border-2 border-line text-fg-2 font-semibold rounded-lg hover:bg-surface transition-all disabled:opacity-50"
                  >
                    ביטול
                  </button>
                  <button
                    type="submit"
                    disabled={isSubmitting || (selectedWorkoutIds.length === 0 && !hasEvent) || (eventOpen && !eventName.trim())}
                    className="flex-1 px-6 py-3 bg-accent text-on-accent font-semibold rounded-lg hover:bg-accent-hover transition-all disabled:opacity-50 disabled:cursor-not-allowed"
                  >
                    {isSubmitting
                      ? 'שומר...'
                      : selectedWorkoutIds.length > 1
                        ? `שמור ${selectedWorkoutIds.length} אימונים${hasEvent ? ' + אירוע' : ''}`
                        : selectedWorkoutIds.length === 0 && hasEvent ? 'שמור אירוע' : 'שמור'
                    }
                  </button>
                </div>
              </form>
            </motion.div>
          </div>
        </>
      )}
    </AnimatePresence>
  )
}
