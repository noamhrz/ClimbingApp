// WhatsApp to the coach(es) — every admin with a phone in Profiles — through the approved
// "myway_broadcast" template (היי {{1}} 👋 / הודעה בנושא: {{2}} / {{3}} / 📌 {{4}} / נועם הרץ · MY WAY).
// Used for the daily alerts, next to the email.
import type { SupabaseClient } from '@supabase/supabase-js'
import twilio from 'twilio'
import { normalizePhone } from '@/lib/phone'
import { TWILIO_FROM, WA_TEMPLATES, waVar } from '@/lib/whatsapp-templates'

export async function whatsappCoaches(db: SupabaseClient, topic: string, body: string, extra: string) {
  if (!WA_TEMPLATES.broadcast) return { sent: 0, reason: 'no template' }
  const { data: admins } = await db.from('Users').select('Email, Name').eq('Role', 'admin')
  if (!admins?.length) return { sent: 0, reason: 'no admins' }
  const { data: profiles } = await db.from('Profiles').select('Email, Phone').in('Email', admins.map(a => a.Email))
  const phoneBy = new Map((profiles ?? []).map(p => [p.Email, normalizePhone(p.Phone)]))
  const tw = twilio(process.env.TWILIO_ACCOUNT_SID!, process.env.TWILIO_AUTH_TOKEN!)
  let sent = 0
  const errors: string[] = []
  for (const a of admins) {
    const phone = phoneBy.get(a.Email)
    if (!phone) continue
    try {
      const msg = await tw.messages.create({
        from: TWILIO_FROM,
        to: `whatsapp:${phone}`,
        contentSid: WA_TEMPLATES.broadcast,
        contentVariables: JSON.stringify({
          '1': waVar(String(a.Name ?? '').split(' ')[0], 'מאמן'),
          '2': waVar(topic),
          '3': waVar(body),
          '4': waVar(extra),
        }),
      })
      sent++
      await db.from('WhatsAppLog').insert({
        Email: a.Email, CalendarID: null, MessageSid: msg.sid, TemplateName: 'coach_alerts', Status: 'sent', SentAt: new Date().toISOString(),
      })
    } catch (e) {
      errors.push(`${a.Email}: ${e instanceof Error ? e.message : String(e)}`)
    }
  }
  return { sent, errors }
}
