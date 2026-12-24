'use client'

// ביקורת מאמן על בדיקות צורה: תור של צילומים שממתינים, לכל אחד תמונה עם השלד והזוויות,
// תגיות מהירות, הערה, תיקון נקודות אם צריך, ואישור או "לתקן".

import { useEffect, useMemo, useState } from 'react'
import { useAuth } from '@/context/AuthContext'
import PoseCanvas from '@/components/form-check/PoseCanvas'
import { getTemplate, type Pt } from '@/lib/form-check/templates'
import { measure, toPixels, toStored } from '@/lib/form-check/points'
import { photoUrl } from '@/lib/form-check/upload'
import {
  getFormCheckExercises, listPendingChecks, reviewCheck, updateCheckPoints,
  type FormCheck, type FormCheckExercise, type ReviewStatus,
} from '@/lib/form-check-api'

const fmtDate = (iso: string) => new Date(iso).toLocaleDateString('he-IL', { day: 'numeric', month: 'numeric', year: '2-digit' })

export default function FormReviewPage() {
  const { currentUser, availableUsers, trainees } = useAuth()
  const [checks, setChecks] = useState<FormCheck[]>([])
  const [exercises, setExercises] = useState<FormCheckExercise[]>([])
  const [err, setErr] = useState('')
  const isStaff = currentUser?.Role === 'coach' || currentUser?.Role === 'admin'

  const names = useMemo(() => {
    const m = new Map<string, string>()
    for (const u of [...(availableUsers ?? []), ...(trainees ?? [])]) m.set(u.Email, u.Name)
    return m
  }, [availableUsers, trainees])

  useEffect(() => {
    if (!isStaff) return
    Promise.all([listPendingChecks(), getFormCheckExercises()])
      .then(([c, e]) => { setChecks(c); setExercises(e) })
      .catch(() => setErr('לא הצלחתי לטעון את התור.'))
  }, [isStaff])

  if (currentUser && !isStaff) return <main className="p-6 text-fg-3">העמוד הזה למאמנים בלבד.</main>

  return (
    <main className="max-w-3xl mx-auto px-4 py-6 pb-28 text-fg">
      <h1 className="text-2xl font-bold">ביקורת בדיקות צורה</h1>
      <p className="text-sm text-fg-3 mt-1">{checks.length ? `${checks.length} צילומים ממתינים` : 'אין צילומים שממתינים לביקורת.'}</p>
      {err && <p className="text-danger text-sm mt-2">{err}</p>}
      <div className="space-y-8 mt-4">
        {checks.map(c => (
          <ReviewCard key={c.FormCheckID} check={c} name={names.get(c.Email) ?? c.Email}
            exercise={exercises.find(e => e.ExerciseID === c.ExerciseID)} reviewer={currentUser?.Email ?? ''}
            onDone={() => setChecks(cs => cs.filter(x => x.FormCheckID !== c.FormCheckID))} />
        ))}
      </div>
    </main>
  )
}

function ReviewCard({ check, name, exercise, reviewer, onDone }: {
  check: FormCheck; name: string; exercise?: FormCheckExercise; reviewer: string; onDone: () => void
}) {
  const t = getTemplate(exercise?.TemplateKey)
  const [img, setImg] = useState<HTMLImageElement | null>(null)
  const w = img ? Math.min(1280, img.naturalWidth) : 800
  const h = img ? Math.round(w / (img.naturalWidth / img.naturalHeight)) : Math.round(800 / (check.ImageAspect || 1))
  const [points, setPoints] = useState<Pt[] | null>(() => toPixels(check.Keypoints, w, h))
  const [moved, setMoved] = useState(false)
  const [focus, setFocus] = useState(0)
  const [tags, setTags] = useState<string[]>(check.ReviewTags ?? [])
  const [note, setNote] = useState(check.CoachNote ?? '')
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState('')

  useEffect(() => {
    if (!check.FileID) return
    photoUrl(check.FileID).then(src => {
      const im = new Image()
      im.onload = () => {
        const iw = Math.min(1280, im.naturalWidth), ih = Math.round(iw / (im.naturalWidth / im.naturalHeight))
        setImg(im); setPoints(toPixels(check.Keypoints, iw, ih)); setMoved(false)
      }
      im.src = src
    })
  }, [check.FileID, check.Keypoints])

  const result = useMemo(
    () => (points && exercise ? measure(exercise.TemplateKey, points, check.HandSide, check.CameraSide ?? 'Right') : null),
    [points, exercise, check.HandSide, check.CameraSide],
  )

  async function submit(status: ReviewStatus) {
    setBusy(true); setMsg('')
    try {
      if (moved && points && result) {
        await updateCheckPoints(check.FormCheckID, toStored(points, w, h), reviewer, result.metrics.map(m => ({ MetricKey: m.key, ValueDeg: Math.round(m.value) })))
      }
      await reviewCheck(check.FormCheckID, { ReviewStatus: status, ReviewTags: tags, CoachNote: note.trim() || null, ReviewedBy: reviewer })
      onDone()
    } catch (e) {
      setMsg(e instanceof Error ? e.message : 'השמירה נכשלה'); setBusy(false)
    }
  }

  return (
    <article className="bg-surface border border-line rounded-xl p-3">
      <header className="flex flex-wrap justify-between gap-2 mb-2">
        <h2 className="font-semibold">{name} · {exercise?.Name ?? `תרגיל ${check.ExerciseID}`}{check.HandSide ? ` · ${check.HandSide === 'Right' ? 'ימין' : 'שמאל'} קדימה` : ''}</h2>
        <span className="text-sm text-muted">{fmtDate(check.CapturedAt)}{check.AdjustedBy ? ' · נקודות תוקנו ידנית' : ''}</span>
      </header>
      <div className="grid gap-3 md:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
        <PoseCanvas image={img} width={w} height={h} points={points} draws={result?.metrics.map(m => m.draw) ?? []} focus={focus}
          usedPoints={result?.usedPoints ?? []} onMove={(i, p) => { setPoints(P => P && P.map((q, j) => (j === i ? p : q))); setMoved(true) }} />
        <div>
          {result?.metrics.map((m, i) => {
            const auto = check.FormCheckMeasurements.find(x => x.MetricKey === m.key)?.AutoValueDeg
            return (
              <button key={m.key} onClick={() => setFocus(i)} aria-pressed={focus === i}
                className={`w-full text-start border-t border-line py-2 px-2 ${focus === i ? 'bg-raised' : ''}`}>
                <span className="flex justify-between items-baseline"><span className="text-fg-2 text-sm">{m.label}</span><b className="text-2xl text-accent">{Math.round(m.value)}°</b></span>
                {auto != null && Math.round(Number(auto)) !== Math.round(m.value) && <span className="text-xs text-muted">המודל מדד {Math.round(Number(auto))}°</span>}
              </button>
            )
          })}
          {result?.flags.map(f => <p key={f.label} className={`text-sm border-t border-line py-2 ${f.ok ? 'text-success' : 'text-fg-3'}`}>{f.label}: {f.ok ? 'כן' : 'לא'}</p>)}
          <div className="flex flex-wrap gap-1.5 mt-3">
            {t?.tags.map(tag => {
              const on = tags.includes(tag)
              return (
                <button key={tag} onClick={() => setTags(ts => (on ? ts.filter(x => x !== tag) : [...ts, tag]))} aria-pressed={on}
                  className={`text-sm min-h-9 px-2.5 rounded-lg border ${on ? 'border-warning text-warning' : 'border-line text-fg-3'}`}>{tag}</button>
              )
            })}
          </div>
          <textarea value={note} onChange={e => setNote(e.target.value)} placeholder="הערה למתאמן" rows={2}
            className="w-full mt-2 bg-raised border border-line rounded-lg p-2 text-base text-fg" />
          <div className="flex gap-2 mt-2">
            <button disabled={busy} onClick={() => submit('approved')} className="flex-1 min-h-11 rounded-lg bg-success/20 border border-success text-success font-semibold disabled:opacity-50">טכניקה תקינה</button>
            <button disabled={busy} onClick={() => submit('needs_work')} className="flex-1 min-h-11 rounded-lg bg-warning/15 border border-warning text-warning font-semibold disabled:opacity-50">לתקן</button>
          </div>
          {msg && <p className="text-danger text-sm mt-2">{msg}</p>}
        </div>
      </div>
    </article>
  )
}
