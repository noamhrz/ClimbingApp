// "The trainee opened the app": stamps Users.LastSeenAt for the signed-in user.
// Called by the app at most once a day per device; feeds the coach's "a week without the app" alert.
import { NextResponse } from 'next/server'
import { createClient } from '@supabase/supabase-js'

export async function POST(request: Request) {
  const token = request.headers.get('authorization')?.replace('Bearer ', '')
  if (!token) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const anon = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!)
  const { data: { user } } = await anon.auth.getUser(token)
  if (!user?.email) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const db = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!)
  const { error } = await db.from('Users').update({ LastSeenAt: new Date().toISOString() }).eq('Email', user.email)
  // the column may not exist yet (migration not run): not an error for the app
  return NextResponse.json({ ok: !error })
}
