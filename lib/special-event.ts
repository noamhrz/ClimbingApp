// Special events ("אירוע"): a competition, an outdoor trip, a test day... marked in the calendar
// from the "add workouts" window. All events are calendar rows under one shared Workouts row
// (Category = EVENT_CATEGORY, migration 20261224_special_events), with the trainee's own name and
// description in Calendar.EventName / EventDescription. In the calendar an event gets its own
// color and a trophy, it is never "started", and it never counts as a missed workout in the
// coach's alerts, reports or the trainee's daily reminder.
import type { SupabaseClient } from '@supabase/supabase-js'

export const EVENT_CATEGORY = 'אירוע'
/** Calendar color of an event (pink: distinct from planned, done, deload, bonus and free). */
export const EVENT_COLOR = '#D9609A'
export const EVENT_ICON = '🏆'

/** "🏆 name" for a calendar row of an event */
export const eventTitle = (name: string | null | undefined) => `${EVENT_ICON} ${name?.trim() || 'אירוע'}`

/** every WorkoutID in the event category (server side: pass the service client) */
export async function eventWorkoutIds(db: SupabaseClient): Promise<number[]> {
  const { data } = await db.from('Workouts').select('WorkoutID').eq('Category', EVENT_CATEGORY).order('WorkoutID')
  return (data ?? []).map(w => w.WorkoutID as number)
}
