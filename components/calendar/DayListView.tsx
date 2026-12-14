'use client'

import { useState, useEffect } from 'react'
import moment from 'moment-timezone'
import { FREE_SESSION_COLOR } from '@/lib/free-session'
import {
  DndContext,
  closestCenter,
  PointerSensor,
  useSensor,
  useSensors,
  type DragEndEvent,
} from '@dnd-kit/core'
import {
  SortableContext,
  useSortable,
  verticalListSortingStrategy,
  arrayMove,
} from '@dnd-kit/sortable'
import { CSS } from '@dnd-kit/utilities'
import { LuBatteryLow, LuCalendar, LuCircleCheck, LuCircleX, LuHourglass, LuHouse, LuLightbulb, LuList, LuMessageSquare, LuPlay, LuSunMedium, LuTimer } from 'react-icons/lu'

interface CalendarEvent {
  id: number
  title: string
  start: Date
  end: Date
  completed: boolean
  color: string
  WorkoutID: number
  Deloading?: boolean
  DeloadingPercentage?: number | null
  StartTime?: string | Date
  Order?: number | null
  EstimatedTotalTime?: number | null
  CoachNote?: string
  free?: boolean
  bonus?: boolean
  ActualMinutes?: number | null
  AvgMinutes?: number | null
}

interface Props {
  events: CalendarEvent[]
  date: Date
  onEventClick: (event: CalendarEvent) => void
  onNavigate: (newDate: Date) => void
  onBackToMonth: () => void
  onReorder?: (orderedIds: number[]) => void
  pendingIds?: Set<number>
  isDesktop?: boolean
  /** today, 2+ open workouts: run them all in a row (in this order) */
  onStartDay?: (events: CalendarEvent[]) => void
  /** today, nothing scheduled: start a workout right now */
  onStartNow?: () => void
}

// A workout counts as missed only after its day is over: today's workouts that
// are not done yet are shown as "מחכה לך היום", never as missed.
function isTodayDate(d: Date | string) {
  return new Date(d).toDateString() === new Date().toDateString()
}
function isPastEvent(e: { end: Date; start: Date }): boolean {
  return new Date(e.end) < new Date() && !isTodayDate(e.start)
}

// Estimated workout duration (minutes) from the workout definition.
// Calendar start/end times are placeholders (they only encode the order in the
// day), so they are never shown; an estimate outside 1–600 min is ignored.
function estMinutes(e: { EstimatedTotalTime?: number | null }): number | null {
  const v = e.EstimatedTotalTime
  if (v == null || !Number.isFinite(v)) return null
  const m = Math.round(v)
  return m > 0 && m <= 600 ? m : null
}
// Done with a reported time → that time; otherwise the estimate
function shownMinutes(e: { completed: boolean; ActualMinutes?: number | null; EstimatedTotalTime?: number | null }): number | null {
  if (e.completed && e.ActualMinutes && e.ActualMinutes > 0) return Math.round(e.ActualMinutes)
  return estMinutes(e)
}

/** Time line of a workout card: actual time when done, else the estimate (+ the average when known). */
function TimeInfo({ event }: { event: CalendarEvent }) {
  const actual = event.completed && event.ActualMinutes && event.ActualMinutes > 0 ? Math.round(event.ActualMinutes) : null
  const est = estMinutes(event)
  if (actual == null && est == null && !event.AvgMinutes) return null
  return (
    <div className="flex flex-col gap-1 text-sm">
      {actual != null ? (
        <div className="inline-flex items-center gap-2 text-success font-semibold" title="זמן אימון בפועל">
          <LuTimer aria-hidden className="w-4 h-4 shrink-0" />
          <span>{fmtMinutes(actual)} <span className="font-normal text-muted">בפועל</span></span>
        </div>
      ) : est != null && (
        <div className="inline-flex items-center gap-2 text-fg-2 font-semibold" title="הערכת זמן">
          <LuTimer aria-hidden className="w-4 h-4 shrink-0 text-muted" />
          <span>כ-{fmtMinutes(est)} <span className="font-normal text-muted">מוערך</span></span>
        </div>
      )}
      {actual == null && event.AvgMinutes ? (
        <div className="inline-flex items-center gap-2 text-fg-3" title="ממוצע של הפעמים האחרונות">
          <span className="w-4 shrink-0" aria-hidden />
          <span>ממוצע בפועל: {fmtMinutes(event.AvgMinutes)}</span>
        </div>
      ) : null}
    </div>
  )
}

function fmtMinutes(m: number): string {
  const h = Math.floor(m / 60)
  const r = m % 60
  if (h === 0) return `${m} דק'`
  return r > 0 ? `${h} ש' ${r} דק'` : `${h} ש'`
}

export function getEventColor(event: CalendarEvent): string {
  if (event.free) return FREE_SESSION_COLOR
  if (event.bonus) return '#E3B341'
  if (event.completed) return '#5FB37A'
  if (event.Deloading) return '#7FB0C9'
  if (isPastEvent(event)) return '#E06A5F'
  return '#E0763A'
}

function EventCardBody({ event, index }: { event: CalendarEvent; index: number }) {
  const color = getEventColor(event)
  return (
    <>
      <div
        className="absolute -top-3 -right-3 w-10 h-10 rounded-full flex items-center justify-center text-on-accent font-bold text-lg shadow-lg"
        style={{ backgroundColor: color }}
      >
        {index + 1}
      </div>
      <div className="space-y-3 pr-4">
        <h3 className="text-xl font-bold text-fg">{event.bonus && <span className="text-warning">⭐ </span>}{event.title}</h3>
        <TimeInfo event={event} />
        <div className="flex gap-2 flex-wrap">
          {event.completed && (
            <span className="inline-flex items-center gap-2 px-4 py-2 bg-success/15 text-success rounded-lg text-sm font-bold">
              <LuCircleCheck aria-hidden className="w-5 h-5 shrink-0" /><span>הושלם</span>
            </span>
          )}
          {event.Deloading && !event.completed && (
            <span className="inline-flex items-center gap-2 px-4 py-2 bg-info/10 text-info rounded-lg text-sm font-bold">
              <LuBatteryLow aria-hidden className="w-5 h-5 shrink-0" /><span>דילודינג {event.DeloadingPercentage}%</span>
            </span>
          )}
          {!event.completed && !event.Deloading && isPastEvent(event) && (
            <span className="inline-flex items-center gap-2 px-4 py-2 bg-danger/15 text-danger rounded-lg text-sm font-bold">
              <LuCircleX aria-hidden className="w-5 h-5 shrink-0" /><span>פספס</span>
            </span>
          )}
          {!event.completed && !event.Deloading && !isPastEvent(event) && (
            <span className="inline-flex items-center gap-2 px-4 py-2 bg-accent/15 text-accent rounded-lg text-sm font-bold">
              <LuHourglass aria-hidden className="w-5 h-5 shrink-0" /><span>{isTodayDate(event.start) ? 'מחכה לך היום' : 'ממתין'}</span>
            </span>
          )}
        </div>
        {event.CoachNote && (
          <div className="p-3 bg-warning/10 border border-warning/40 rounded-lg">
            <p className="text-xs font-semibold text-warning mb-1 flex items-center gap-1.5">
              <LuMessageSquare aria-hidden className="w-3.5 h-3.5" />הערת המאמן:
            </p>
            <p className="text-sm text-fg-2 whitespace-pre-wrap line-clamp-4">{event.CoachNote}</p>
          </div>
        )}
      </div>
    </>
  )
}

function SortableEventCard({
  event,
  index,
  onEventClick,
  isPending,
}: {
  event: CalendarEvent
  index: number
  onEventClick: (event: CalendarEvent) => void
  isPending: boolean
}) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({ id: event.id })
  const color = getEventColor(event)

  return (
    <div
      ref={setNodeRef}
      style={{
        transform: CSS.Transform.toString(transform),
        transition,
        borderRightColor: color,
      }}
      className={`group relative bg-surface rounded-xl p-6 pl-10 border-r-8 transition-shadow cursor-pointer
 ${isDragging ? 'opacity-50 shadow-xl z-50' : ''}
 ${isPending ? 'border-dashed opacity-80' : ''}
 `}
      onClick={() => onEventClick(event)}
    >
      <div
        className="absolute top-1/2 -translate-y-1/2 left-2 w-6 h-8 flex items-center justify-center cursor-grab active:cursor-grabbing text-faint hover:text-muted select-none touch-none"
        {...listeners}
        {...attributes}
        onClick={e => e.stopPropagation()}
      >
        <span className="text-lg">⠿</span>
      </div>

      <EventCardBody event={event} index={index} />

      <div className="absolute top-4 left-10 opacity-0 group-hover:opacity-100 transition-opacity">
        <div className="px-3 py-1 bg-accent text-on-accent rounded-lg text-xs font-medium">
          לחץ להתחלה
        </div>
      </div>
    </div>
  )
}

export default function DayListView({
  events,
  date,
  onEventClick,
  onNavigate,
  onBackToMonth,
  onReorder,
  pendingIds,
  isDesktop,
  onStartDay,
  onStartNow,
}: Props) {
  const [sortedEvents, setSortedEvents] = useState<CalendarEvent[]>([])

  useEffect(() => {
    const selectedDate = moment(date).format('YYYY-MM-DD')
    const filtered = events
      .filter(e => moment(e.start).format('YYYY-MM-DD') === selectedDate)
      .sort((a, b) => {
        const aOrder = a.Order ?? 0
        const bOrder = b.Order ?? 0
        if (aOrder !== bOrder) return aOrder - bOrder
        return a.start.getTime() - b.start.getTime()
      })
    setSortedEvents(filtered)
  }, [events, date])

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 8 } })
  )

  const handleDragEnd = (dragEvent: DragEndEvent) => {
    const { active, over } = dragEvent
    if (!over || active.id === over.id) return
    const oldIndex = sortedEvents.findIndex(e => e.id === active.id)
    const newIndex = sortedEvents.findIndex(e => e.id === over.id)
    const reordered = arrayMove(sortedEvents, oldIndex, newIndex)
    setSortedEvents(reordered)
    onReorder?.(reordered.map(e => e.id))
  }

  const goToPrevDay = () => onNavigate(moment(date).subtract(1, 'day').toDate())
  const goToNextDay = () => onNavigate(moment(date).add(1, 'day').toDate())
  const goToToday = () => onNavigate(new Date())
  const isToday = moment(date).format('YYYY-MM-DD') === moment().format('YYYY-MM-DD')

  useEffect(() => {
    const handleKeyPress = (e: KeyboardEvent) => {
      if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') e.preventDefault()
      // right-to-left: → goes back a day, ← goes to the next day
      if (e.key === 'ArrowRight') goToPrevDay()
      if (e.key === 'ArrowLeft') goToNextDay()
      if (e.key === 'm' || e.key === 'M') onBackToMonth()
      if (e.key === 't' || e.key === 'T') goToToday()
    }
    window.addEventListener('keydown', handleKeyPress)
    return () => window.removeEventListener('keydown', handleKeyPress)
  }, [date])

  useEffect(() => {
    let touchStartX = 0
    let touchStartY = 0
    const handleTouchStart = (e: TouchEvent) => {
      touchStartX = e.touches[0].clientX
      touchStartY = e.touches[0].clientY
    }
    const handleTouchEnd = (e: TouchEvent) => {
      const diffX = touchStartX - e.changedTouches[0].clientX
      const diffY = touchStartY - e.changedTouches[0].clientY
      if (Math.abs(diffX) > Math.abs(diffY) && Math.abs(diffX) > 50) {
        if (diffX > 0) goToPrevDay()
        else goToNextDay()
      }
      if (diffY < -50 && Math.abs(diffY) > Math.abs(diffX)) onBackToMonth()
    }
    window.addEventListener('touchstart', handleTouchStart)
    window.addEventListener('touchend', handleTouchEnd)
    return () => {
      window.removeEventListener('touchstart', handleTouchStart)
      window.removeEventListener('touchend', handleTouchEnd)
    }
  }, [date])

  return (
    <div className="bg-surface rounded-xl ">
      {/* Floating Navigation Buttons */}
      <div className="hidden md:flex fixed bottom-48 left-6 z-40 flex-col gap-2">
        <button
          onClick={goToPrevDay}
          className="w-14 h-14 bg-accent hover:bg-accent-hover text-on-accent rounded-full flex items-center justify-center text-2xl transition-all hover:scale-110 active:scale-95"
          title="יום קודם (→)"
          aria-label="יום קודם"
        >
          →
        </button>
        <button
          onClick={goToNextDay}
          className="w-14 h-14 bg-accent hover:bg-accent-hover text-on-accent rounded-full flex items-center justify-center text-2xl transition-all hover:scale-110 active:scale-95"
          title="יום הבא (←)"
          aria-label="יום הבא"
        >
          ←
        </button>
        <button
          onClick={onBackToMonth}
          className="w-14 h-14 bg-info hover:bg-info text-on-accent rounded-full flex items-center justify-center text-xl transition-all hover:scale-110 active:scale-95"
          title="חזרה לחודש (M)"
          aria-label="חזרה לחודש"
        >
          <LuCalendar aria-hidden className="w-6 h-6" />
        </button>
        {!isToday && (
          <button
            onClick={goToToday}
            className="w-14 h-14 bg-success hover:bg-success/90 text-on-accent rounded-full flex items-center justify-center text-xl transition-all hover:scale-110 active:scale-95"
            title="קפיצה להיום (T)"
            aria-label="קפיצה להיום"
          >
            <LuHouse aria-hidden className="w-6 h-6" />
          </button>
        )}
      </div>

      {/* Header with Navigation */}
      <div className="sticky top-0 bg-surface border-b px-6 py-4 z-10">
        <div className="flex items-center justify-between mb-4">
          <button
            onClick={goToPrevDay}
            aria-label="יום קודם"
            className="min-w-11 min-h-11 p-3 hover:bg-raised rounded-full transition-colors active:bg-raised"
          >
            <span className="text-3xl">→</span>
          </button>

          <div className="text-center">
            <div className={`text-5xl font-bold mb-2 ${isToday ? 'text-warning' : 'text-fg'}`}>
              {moment(date).format('D')}
            </div>
            <h2 className="text-2xl font-bold text-fg">{moment(date).format('dddd')}</h2>
            <p className="text-sm text-muted mt-1">{moment(date).format('MMMM YYYY')}</p>
            {isToday && (
              <div className="mt-2 inline-block px-3 py-1 bg-warning text-on-accent rounded-full text-xs font-bold">
                היום
              </div>
            )}
          </div>

          <button
            onClick={goToNextDay}
            aria-label="יום הבא"
            className="min-w-11 min-h-11 p-3 hover:bg-raised rounded-full transition-colors active:bg-raised"
          >
            <span className="text-3xl">←</span>
          </button>
        </div>

        <div className="flex gap-2 justify-center">
          <button
            onClick={onBackToMonth}
            className="inline-flex items-center gap-1.5 min-h-11 px-4 bg-info/10 hover:bg-info/20 text-info rounded-full transition-colors text-sm font-medium"
          >
            <LuCalendar aria-hidden className="w-4 h-4 shrink-0" />חזרה לחודש
          </button>
          {!isToday && (
            <button
              onClick={goToToday}
              className="inline-flex items-center gap-1.5 min-h-11 px-4 bg-success/15 hover:bg-success/25 text-success rounded-full transition-colors text-sm font-medium"
            >
              <LuHouse aria-hidden className="w-4 h-4 shrink-0" />קפיצה להיום
            </button>
          )}
        </div>

        <div className="text-center mt-4">
          <div className="inline-flex items-center gap-3 flex-wrap justify-center">
            <span className="inline-flex items-center gap-2 px-4 py-2 bg-surface text-fg-2 rounded-full text-sm font-medium">
              <LuList aria-hidden className="w-4 h-4 shrink-0" />
              <span>{sortedEvents.length} אימונים</span>
            </span>
            {sortedEvents.some(e => shownMinutes(e) != null) && (() => {
              const totalMinutes = sortedEvents.reduce((sum, e) => sum + (shownMinutes(e) ?? 0), 0)
              const label = `כ-${fmtMinutes(totalMinutes)}`
              return (
                <span className="inline-flex items-center gap-2 px-4 py-2 bg-info/10 text-info rounded-full text-sm font-medium">
                  <LuTimer aria-hidden className="w-4 h-4 shrink-0" />
                  <span>{label}</span>
                </span>
              )
            })()}
            {sortedEvents.filter(e => e.completed).length > 0 && (
              <span className="inline-flex items-center gap-2 px-4 py-2 bg-success/15 text-success rounded-full text-sm font-medium">
                <LuCircleCheck aria-hidden className="w-4 h-4 shrink-0" />
                <span>{sortedEvents.filter(e => e.completed).length} הושלמו</span>
              </span>
            )}
            {sortedEvents.filter(e => !e.completed && isPastEvent(e)).length > 0 && (
              <span className="inline-flex items-center gap-2 px-4 py-2 bg-danger/15 text-danger rounded-full text-sm font-medium">
                <LuCircleX aria-hidden className="w-4 h-4 shrink-0" />
                <span>{sortedEvents.filter(e => !e.completed && isPastEvent(e)).length} פספסו</span>
              </span>
            )}
            {sortedEvents.filter(e => !e.completed && !isPastEvent(e)).length > 0 && (
              <span className="inline-flex items-center gap-2 px-4 py-2 bg-accent/15 text-accent rounded-full text-sm font-medium">
                <LuHourglass aria-hidden className="w-4 h-4 shrink-0" />
                <span>{sortedEvents.filter(e => !e.completed && !isPastEvent(e)).length} {isToday ? 'מחכים לך היום' : 'ממתינים'}</span>
              </span>
            )}
          </div>
        </div>

        <div className="text-center mt-3 text-xs text-faint">
          {isDesktop
            ? '💡 קיצורי מקלדת: ← → (ימים) | M (חודש) | T (היום) | גרור אימונים לשינוי סדר'
            : '💡 קיצורי מקלדת: ← → (ימים) | M (חודש) | T (היום)'}
        </div>
      </div>

      {/* Events List */}
      <div className="p-6">
        {isToday && onStartDay && sortedEvents.filter(e => !e.completed).length >= 2 && (
          <div className="max-w-3xl mx-auto mb-4">
            <button
              type="button"
              onClick={() => onStartDay(sortedEvents.filter(e => !e.completed))}
              className="w-full min-h-14 rounded-2xl bg-accent text-on-accent text-lg font-extrabold inline-flex items-center justify-center gap-2 hover:bg-accent-hover"
            >
              <LuPlay aria-hidden className="w-5 h-5" />
              כל אימוני היום ברצף ({sortedEvents.filter(e => !e.completed).length})
            </button>
            <p className="text-xs text-muted text-center mt-1.5">אחד אחרי השני לפי הסדר. כל אימון נשמר כשמסיימים אותו.</p>
          </div>
        )}
        {sortedEvents.length === 0 ? (
          <div className="text-center py-16">
            <LuSunMedium aria-hidden className="w-20 h-20 mx-auto mb-6 text-warning" strokeWidth={1.25} />
            <h3 className="text-2xl font-bold text-fg-2 mb-2">יום מנוחה</h3>
            <p className="text-muted">אין אימונים מתוכננים היום</p>
            {isToday && onStartNow ? (
              <button
                type="button"
                onClick={onStartNow}
                className="mt-6 inline-flex items-center gap-2 min-h-12 px-6 rounded-full bg-accent text-on-accent font-extrabold hover:bg-accent-hover"
              >
                <LuPlay aria-hidden className="w-5 h-5" />
                התחלת אימון עכשיו
              </button>
            ) : (
              <p className="text-faint text-sm mt-2">תהנה מהיום החופשי! 😊</p>
            )}
          </div>
        ) : isDesktop && onReorder ? (
          <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={handleDragEnd}>
            <SortableContext items={sortedEvents.map(e => e.id)} strategy={verticalListSortingStrategy}>
              <div className="space-y-4 max-w-3xl mx-auto">
                {sortedEvents.map((event, index) => (
                  <SortableEventCard
                    key={event.id}
                    event={event}
                    index={index}
                    onEventClick={onEventClick}
                    isPending={pendingIds?.has(event.id) ?? false}
                  />
                ))}
              </div>
            </SortableContext>
          </DndContext>
        ) : (
          <div className="space-y-4 max-w-3xl mx-auto">
            {sortedEvents.map((event, index) => {
              const color = getEventColor(event)
              const isPending = pendingIds?.has(event.id) ?? false
              return (
                <div
                  key={event.id}
                  onClick={() => onEventClick(event)}
                  className={`group relative bg-surface rounded-xl p-6 transition-all cursor-pointer border-r-8 active:bg-surface hover:translate-x-[-4px] ${isPending ? 'border-dashed opacity-80' : ''}`}
                  style={{ borderRightColor: color }}
                >
                  <div
                    className="absolute -top-3 -right-3 w-10 h-10 rounded-full flex items-center justify-center text-on-accent font-bold text-lg shadow-lg"
                    style={{ backgroundColor: color }}
                  >
                    {index + 1}
                  </div>
                  <div className="space-y-3 pr-4">
                    <h3 className="text-xl font-bold text-fg">{event.bonus && <span className="text-warning">⭐ </span>}{event.title}</h3>
                    <TimeInfo event={event} />
                    <div className="flex gap-2 flex-wrap">
                      {event.completed && (
                        <span className="inline-flex items-center gap-2 px-4 py-2 bg-success/15 text-success rounded-lg text-sm font-bold">
                          <LuCircleCheck aria-hidden className="w-5 h-5 shrink-0" /><span>הושלם</span>
                        </span>
                      )}
                      {event.Deloading && !event.completed && (
                        <span className="inline-flex items-center gap-2 px-4 py-2 bg-info/10 text-info rounded-lg text-sm font-bold">
                          <LuBatteryLow aria-hidden className="w-5 h-5 shrink-0" /><span>דילודינג {event.DeloadingPercentage}%</span>
                        </span>
                      )}
                      {!event.completed && !event.Deloading && isPastEvent(event) && (
                        <span className="inline-flex items-center gap-2 px-4 py-2 bg-danger/15 text-danger rounded-lg text-sm font-bold">
                          <LuCircleX aria-hidden className="w-5 h-5 shrink-0" /><span>פספס</span>
                        </span>
                      )}
                      {!event.completed && !event.Deloading && !isPastEvent(event) && (
                        <span className="inline-flex items-center gap-2 px-4 py-2 bg-accent/15 text-accent rounded-lg text-sm font-bold">
                          <LuHourglass aria-hidden className="w-5 h-5 shrink-0" /><span>{isTodayDate(event.start) ? 'מחכה לך היום' : 'ממתין'}</span>
                        </span>
                      )}
                    </div>
                    {event.CoachNote && (
                      <div className="p-3 bg-warning/10 border border-warning/40 rounded-lg">
                        <p className="text-xs font-semibold text-warning mb-1 flex items-center gap-1.5">
                          <LuMessageSquare aria-hidden className="w-3.5 h-3.5" />הערת המאמן:
                        </p>
                        <p className="text-sm text-fg-2 whitespace-pre-wrap line-clamp-4">{event.CoachNote}</p>
                      </div>
                    )}
                  </div>
                  <div className="absolute top-4 left-4 opacity-0 group-hover:opacity-100 transition-opacity">
                    <div className="px-3 py-1 bg-accent text-on-accent rounded-lg text-xs font-medium">
                      לחץ להתחלה
                    </div>
                  </div>
                </div>
              )
            })}
          </div>
        )}
        {/* today already has workouts (done or not): one more, right now */}
        {isToday && onStartNow && sortedEvents.length > 0 && (
          <div className="max-w-3xl mx-auto mt-4">
            <button
              type="button"
              onClick={onStartNow}
              className="w-full min-h-12 rounded-2xl border-2 border-dashed border-accent/60 text-accent font-extrabold inline-flex items-center justify-center gap-2 hover:bg-accent/10"
            >
              <LuPlay aria-hidden className="w-4 h-4" />
              אימון נוסף עכשיו
            </button>
          </div>
        )}
      </div>

      {/* Summary Footer */}
      {sortedEvents.length > 0 && (
        <div className="border-t p-6 bg-surface">
          <div className="max-w-3xl mx-auto">
            <h3 className="text-lg font-bold text-fg-2 mb-4 text-center">סיכום היום</h3>
            <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
              <div className="text-center p-4 bg-surface rounded-lg ">
                <div className="text-3xl font-bold text-fg-2 mb-1">{sortedEvents.length}</div>
                <div className="text-sm text-fg-3">סה"כ</div>
              </div>
              <div className="text-center p-4 bg-surface rounded-lg ">
                <div className="text-3xl font-bold text-success mb-1">
                  {sortedEvents.filter(e => e.completed).length}
                </div>
                <div className="text-sm text-fg-3">הושלמו</div>
              </div>
              <div className="text-center p-4 bg-surface rounded-lg ">
                <div className="text-3xl font-bold text-danger mb-1">
                  {sortedEvents.filter(e => !e.completed && isPastEvent(e)).length}
                </div>
                <div className="text-sm text-fg-3">פספסו</div>
              </div>
              <div className="text-center p-4 bg-surface rounded-lg ">
                <div className="text-3xl font-bold text-accent mb-1">
                  {sortedEvents.filter(e => !e.completed && !isPastEvent(e)).length}
                </div>
                <div className="text-sm text-fg-3">{isToday ? 'מחכים לך היום' : 'ממתינים'}</div>
              </div>
            </div>
          </div>
        </div>
      )}

      <div className="lg:hidden text-center py-4 text-xs text-faint">
        <LuLightbulb aria-hidden className="inline-block w-[1.1em] h-[1.1em] align-[-0.15em] me-1.5" />החלק ימינה/שמאלה למעבר בין ימים | החלק למטה לחודש
      </div>
    </div>
  )
}
