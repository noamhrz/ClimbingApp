// Browser side of lib/special-event.ts: the shared event workout, looked up once per page load.
import { supabase } from '@/lib/supabaseClient'
import { eventWorkoutIds } from '@/lib/special-event'

let cached: Promise<number | null> | null = null

/** WorkoutID of the shared event workout, or null when the row doesn't exist yet (SQL not run). */
export function getEventWorkoutId(): Promise<number | null> {
  cached ??= eventWorkoutIds(supabase).then(ids => ids[0] ?? null)
    .then(id => { if (id == null) cached = null; return id })
  return cached
}
