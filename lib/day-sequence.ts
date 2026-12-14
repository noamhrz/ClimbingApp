// "All of today's workouts in a row": the day's open workouts, in their calendar order, travel in
// the URL (?day=cid-wid_cid-wid…). Each workout is saved on its own when it is finished; the
// workout page then offers the next one, and after the last one a summary of the day.

export interface DayItem { calendarId: number; workoutId: number }

export const dayParam = (items: DayItem[]) => items.map(i => `${i.calendarId}-${i.workoutId}`).join('_')

export function parseDay(param: string | null | undefined): DayItem[] {
  if (!param) return []
  return param.split('_').map(p => {
    const [c, w] = p.split('-').map(Number)
    return { calendarId: c, workoutId: w }
  }).filter(i => i.calendarId > 0 && i.workoutId > 0)
}

export const workoutHref = (item: DayItem, day?: string) =>
  `/workout/${item.workoutId}?calendar=${item.calendarId}${day ? `&day=${day}` : ''}`

/** where "start all of today's workouts" goes: the first one, carrying the whole list */
export const startDayHref = (items: DayItem[]) => workoutHref(items[0], dayParam(items))
