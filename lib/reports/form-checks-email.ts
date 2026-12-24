// Reminder to the coach: form checks (photos) still waiting for review.
// Sent by /api/cron/coach-daily every FORM_CHECK_EVERY_DAYS days, only when something is waiting.

import type { SupabaseClient } from '@supabase/supabase-js'
import type { Trainee } from './data'
import type { ReportEmail } from './build'
import { C, APP_URL, card, esc, heading, layout } from './email-kit'

export const FORM_CHECK_EVERY_DAYS = 3

/** true on every FORM_CHECK_EVERY_DAYS-th day (counted from 1970-01-01), so the rhythm is fixed */
export function formCheckReminderDue(today: string): boolean {
  const day = Math.floor(Date.parse(`${today}T12:00:00Z`) / 86_400_000)
  return day % FORM_CHECK_EVERY_DAYS === 0
}

interface Row { Email: string; ExerciseID: number; HandSide: string | null; CapturedAt: string; Exercises: { Name: string } | { Name: string }[] | null }

export async function buildFormChecks(db: SupabaseClient, trainees: Trainee[], today: string): Promise<ReportEmail> {
  const { data, error } = await db
    .from('FormChecks')
    .select('Email, ExerciseID, HandSide, CapturedAt, Exercises(Name)')
    .eq('ReviewStatus', 'pending')
    .order('CapturedAt', { ascending: true })
  if (error) throw error
  const rows = (data ?? []) as Row[]

  const nameOf = new Map(trainees.map(t => [t.email, t.name]))
  const byTrainee = new Map<string, Row[]>()
  for (const r of rows) byTrainee.set(r.Email, [...(byTrainee.get(r.Email) ?? []), r])

  const daysAgo = (iso: string) => Math.max(0, Math.round((Date.parse(`${today}T12:00:00Z`) - Date.parse(iso)) / 86_400_000))
  const exName = (r: Row) => (Array.isArray(r.Exercises) ? r.Exercises[0]?.Name : r.Exercises?.Name) ?? `תרגיל ${r.ExerciseID}`
  const side = (r: Row) => (r.HandSide === 'Right' ? ' · ימין' : r.HandSide === 'Left' ? ' · שמאל' : '')
  const reviewUrl = `${APP_URL}/coach/form-review`

  const cards = [...byTrainee.entries()].map(([email, list]) => {
    const oldest = daysAgo(list[0].CapturedAt)
    return card({
      stripe: oldest >= 7 ? C.warning : C.accent,
      name: nameOf.get(email) ?? email,
      badge: list.length === 1 ? 'צילום אחד' : `${list.length} צילומים`,
      badgeColor: oldest >= 7 ? C.warning : C.accent,
      lines: list.map(r => `${esc(exName(r))}${side(r)} <span style="color:${C.muted};">· ממתין ${daysAgo(r.CapturedAt)} ימים</span>`),
    })
  })

  const total = rows.length
  const title = total === 1 ? 'צילום אחד ממתין לביקורת' : `${total} צילומים ממתינים לביקורת`
  const body = `${heading(title, `${byTrainee.size} מתאמנים`)}${cards.join('')}
    <tr><td style="padding:14px 4px;"><a href="${reviewUrl}" style="display:inline-block;background:${C.accent};color:#14110E;font-weight:800;padding:10px 18px;border-radius:10px;text-decoration:none;">לתור הביקורת ←</a></td></tr>`

  const textLines = [...byTrainee.entries()].map(([email, list]) => `${nameOf.get(email) ?? email}: ${list.map(r => exName(r) + side(r)).join(', ')}`)
  return {
    subject: `בדיקות צורה: ${title}`,
    html: layout({ title, kicker: 'תזכורת בדיקות צורה', dateLine: today.split('-').reverse().join('.'), body, footerLink: { href: reviewUrl, label: 'תור הביקורת באפליקציה' } }),
    text: `${title}\n\n${textLines.join('\n')}\n\n${reviewUrl}`,
    count: total,
    whatsapp: textLines.join('\n'),
    whatsappCount: total,
  }
}
