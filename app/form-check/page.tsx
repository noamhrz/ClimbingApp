'use client'

// בדיקת צורה מתמונה: בוחרים תרגיל, מעלים תמונה בנקודה הנמוכה, מתקנים נקודות אם צריך ושומרים.
// למטה: ההתקדמות בתרגיל (שלד מוקדם מול אחרון, ציר רמות והיסטוריה עם ביקורות המאמן).

import { Suspense, useCallback, useEffect, useMemo, useState } from 'react'
import { useSearchParams } from 'next/navigation'
import { useAuth } from '@/context/AuthContext'
import PoseCanvas from '@/components/form-check/PoseCanvas'
import GhostOverlay from '@/components/form-check/GhostOverlay'
import { getTemplate, type Pt, type Side } from '@/lib/form-check/templates'
import { detectPose, loadPose } from '@/lib/form-check/pose'
import { fromLandmarks, measure, toStored } from '@/lib/form-check/points'
import { uploadFormPhoto, photoUrl } from '@/lib/form-check/upload'
import {
  getFormCheckExercises, getLevels, listChecks, saveCheck,
  type FormCheck, type FormCheckExercise, type FormLevel,
} from '@/lib/form-check-api'
import { LuCamera, LuCircleCheck, LuCircleAlert, LuClock } from 'react-icons/lu'

const fmtDate = (iso: string) => new Date(iso).toLocaleDateString('he-IL', { day: 'numeric', month: 'numeric', year: '2-digit' })
const STATUS = {
  pending: { label: 'ממתין לביקורת', cls: 'text-muted', Icon: LuClock },
  approved: { label: 'טכניקה תקינה', cls: 'text-success', Icon: LuCircleCheck },
  needs_work: { label: 'לתקן', cls: 'text-warning', Icon: LuCircleAlert },
} as const

export default function FormCheckPage() {
  return <Suspense fallback={null}><FormCheck /></Suspense>
}

function FormCheck() {
  const params = useSearchParams()
  const wantExercise = Number(params.get('exercise')) || null
  const calendarId = Number(params.get('calendar')) || null
  const { currentUser, activeUser } = useAuth()
  const email = activeUser?.Email ?? ''

  const [exercises, setExercises] = useState<FormCheckExercise[] | null>(null)
  const [exId, setExId] = useState<number | null>(null)
  const [levels, setLevels] = useState<FormLevel[]>([])
  const [levelId, setLevelId] = useState<number | null>(null)
  const [side, setSide] = useState<Side>('Right')
  const [history, setHistory] = useState<FormCheck[]>([])
  const [loadErr, setLoadErr] = useState('')

  const exercise = (exercises ?? []).find(e => e.ExerciseID === exId) ?? null
  const template = getTemplate(exercise?.TemplateKey)

  // photo + points
  const [photo, setPhoto] = useState<HTMLCanvasElement | null>(null)
  const [size, setSize] = useState({ w: 0, h: 0 })
  const [points, setPoints] = useState<Pt[] | null>(null)
  const [autoPoints, setAutoPoints] = useState<Pt[] | null>(null)
  const [cameraSide, setCameraSide] = useState<Side>('Right')
  const [moved, setMoved] = useState(false)
  const [focus, setFocus] = useState(0)
  const [status, setStatus] = useState('')
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    getFormCheckExercises()
      .then(list => { setExercises(list); setExId(id => id ?? (list.some(e => e.ExerciseID === wantExercise) ? wantExercise : list[0]?.ExerciseID ?? null)) })
      .catch(() => setLoadErr('לא הצלחתי לטעון את התרגילים. האם הטבלאות של בדיקת צורה נוצרו?'))
    loadPose().catch(() => {}) // start loading the model in the background
  }, [wantExercise])

  const reloadHistory = useCallback(async () => {
    if (!email || !exId) return
    setHistory(await listChecks(email, exId).catch(() => []))
  }, [email, exId])

  useEffect(() => {
    if (!exId) return
    getLevels(exId).then(l => { setLevels(l); setLevelId(l[0]?.LevelID ?? null) }).catch(() => setLevels([]))
    reloadHistory()
  }, [exId, reloadHistory])

  const result = useMemo(
    () => (points && exercise ? measure(exercise.TemplateKey, points, template?.perSide ? side : null, cameraSide) : null),
    [points, exercise, template, side, cameraSide],
  )
  const autoResult = useMemo(
    () => (autoPoints && exercise ? measure(exercise.TemplateKey, autoPoints, template?.perSide ? side : null, cameraSide) : null),
    [autoPoints, exercise, template, side, cameraSide],
  )

  async function onFile(file: File) {
    setStatus('טוען תמונה…'); setPoints(null); setAutoPoints(null); setMoved(false); setFocus(0)
    const img = new Image()
    img.src = URL.createObjectURL(file)
    await img.decode()
    const k = Math.min(1, 1280 / Math.max(img.naturalWidth, img.naturalHeight))
    const cv = document.createElement('canvas')
    cv.width = Math.round(img.naturalWidth * k); cv.height = Math.round(img.naturalHeight * k)
    cv.getContext('2d')!.drawImage(img, 0, 0, cv.width, cv.height)
    setPhoto(cv)
    setSize({ w: cv.width, h: cv.height })
    setStatus('מזהה מפרקים…')
    try {
      const lm = await detectPose(cv)
      if (!lm) { setStatus('לא זוהה אדם בתמונה. צלמו כשכל הגוף בתמונה ובלי אנשים נוספים.'); return }
      const r = fromLandmarks(lm, cv.width, cv.height)
      setPoints(r.points); setAutoPoints(r.points.map(p => ({ ...p }))); setCameraSide(r.cameraSide)
      setStatus('אפשר לגרור נקודות כדי לדייק.')
    } catch (e) {
      setStatus(e instanceof Error ? e.message : 'הזיהוי נכשל')
    }
  }

  async function onSave() {
    if (!points || !result || !exercise || !photo || !currentUser) return
    setSaving(true); setStatus('שומר…')
    try {
      const blob = await new Promise<Blob>((res, rej) => photo.toBlob(b => (b ? res(b) : rej(new Error('תמונה ריקה'))), 'image/jpeg', 0.85))
      const day = new Date().toISOString().slice(0, 10)
      const fileId = await uploadFormPhoto(blob, email, `form-check_${template?.key}_${day}.jpg`)
      await saveCheck(
        {
          Email: email, ExerciseID: exercise.ExerciseID, LevelID: levelId,
          HandSide: template?.perSide ? side : null, CalendarID: calendarId, FileID: fileId,
          Keypoints: toStored(points, size.w, size.h), ImageAspect: size.w / size.h, CameraSide: cameraSide,
          CreatedBy: currentUser.Email, AdjustedBy: moved ? currentUser.Email : null,
        },
        result.metrics.map((m, i) => {
          const v = Math.round(m.value), a = Math.round(autoResult?.metrics[i]?.value ?? m.value)
          return { MetricKey: m.key, ValueDeg: v, AutoValueDeg: a, Adjusted: v !== a }
        }),
      )
      setStatus('נשמר. המדידה ממתינה לביקורת של המאמן.')
      setPoints(null); setPhoto(null)
      reloadHistory()
    } catch (e) {
      setStatus(e instanceof Error ? `השמירה נכשלה: ${e.message}` : 'השמירה נכשלה')
    } finally { setSaving(false) }
  }

  const checks = history.filter(c => !template?.perSide || c.HandSide === side)

  return (
    <main className="max-w-3xl mx-auto px-4 py-6 pb-28 text-fg">
      <h1 className="text-2xl font-bold">בדיקת צורה</h1>
      <p className="text-sm text-fg-3 mt-1">תמונה בנקודה הכי נמוכה של התרגיל. יש וידאו? עוצרים בנקודה הנמוכה ומצלמים מסך.</p>
      {loadErr && <p className="text-danger text-sm mt-3">{loadErr}</p>}
      {!loadErr && exercises?.length === 0 && <p className="text-sm text-muted mt-3">עדיין אין תרגילים עם בדיקת צורה. מגדירים אותם בעורך התרגילים, בשדה &quot;בדיקת צורה מתמונה&quot;.</p>}

      <div className="flex gap-2 overflow-x-auto mt-4 pb-1" role="group" aria-label="תרגיל">
        {(exercises ?? []).map(e => (
          <button key={e.ExerciseID} onClick={() => { setExId(e.ExerciseID); setPoints(null) }}
            className={`shrink-0 min-h-11 px-4 rounded-lg border text-sm ${e.ExerciseID === exId ? 'bg-accent text-on-accent border-accent font-semibold' : 'bg-surface border-line text-fg-2'}`}>
            {e.Name}
          </button>
        ))}
      </div>

      {template && (
        <section className="mt-4 bg-surface border border-line rounded-xl p-4 border-s-4 border-s-accent">
          <ol className="list-decimal ps-5 space-y-1 text-sm text-fg-2">{template.how.map(h => <li key={h}>{h}</li>)}</ol>
          <div className="flex flex-wrap gap-3 mt-3">
            {template.perSide && (
              <div className="flex gap-1" role="group" aria-label="רגל קדמית">
                {(['Right', 'Left'] as Side[]).map(s => (
                  <button key={s} onClick={() => setSide(s)} aria-pressed={side === s}
                    className={`min-h-11 px-3 rounded-lg border text-sm ${side === s ? 'border-accent text-accent font-semibold' : 'border-line text-fg-3'}`}>
                    {s === 'Right' ? 'ימין קדימה' : 'שמאל קדימה'}
                  </button>
                ))}
              </div>
            )}
            {levels.length > 0 && (
              <label className="flex items-center gap-2 text-sm text-fg-3">רמה
                <select value={levelId ?? ''} onChange={e => setLevelId(Number(e.target.value))}
                  className="min-h-11 bg-raised border border-line rounded-lg px-2 text-fg text-base">
                  {levels.map(l => <option key={l.LevelID} value={l.LevelID}>{l.Name}</option>)}
                </select>
              </label>
            )}
          </div>
        </section>
      )}

      <PhotoGuide />

      <section className="mt-4">
        <label className="inline-flex items-center gap-2 min-h-11 px-4 rounded-lg bg-accent text-on-accent font-semibold cursor-pointer">
          <LuCamera aria-hidden />העלאת תמונה
          <input type="file" accept="image/*" hidden onChange={e => { const f = e.target.files?.[0]; e.target.value = ''; if (f) onFile(f) }} />
        </label>
        {status && <p className="text-sm text-muted mt-2" role="status">{status}</p>}

        {photo && (
          <div className="mt-3 grid gap-4 md:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
            <PoseCanvas image={photo} width={size.w} height={size.h} points={points}
              draws={result?.metrics.map(m => m.draw) ?? []} focus={focus} usedPoints={result?.usedPoints ?? []}
              onMove={(i, p) => { setPoints(P => P && P.map((q, j) => (j === i ? p : q))); setMoved(true) }} />
            <div>
              {result?.metrics.map((m, i) => (
                <button key={m.key} onClick={() => setFocus(i)} aria-pressed={focus === i}
                  className={`w-full text-start border-t border-line py-3 px-2 ${focus === i ? 'bg-raised shadow-[inset_-4px_0_0_var(--color-accent)]' : ''}`}>
                  <span className="flex justify-between items-baseline gap-2">
                    <span className="text-fg-2">{m.label}</span>
                    <b className="text-3xl text-accent">{Math.round(m.value)}°</b>
                  </span>
                  <span className="block text-xs text-muted mt-1">{m.ref}</span>
                </button>
              ))}
              {result?.flags.map(f => (
                <p key={f.label} className={`flex items-center gap-2 text-sm border-t border-line py-2 ${f.ok ? 'text-success' : 'text-fg-3'}`}>
                  {f.ok ? <LuCircleCheck aria-hidden /> : <LuCircleAlert aria-hidden />}{f.label}{f.ok ? '' : ': לא'}
                </p>
              ))}
              {template && <p className="text-xs text-faint mt-2">{template.caveat}</p>}
              {points && (
                <button onClick={onSave} disabled={saving || !result}
                  className="mt-3 w-full min-h-11 rounded-lg bg-accent text-on-accent font-semibold disabled:opacity-50">
                  {saving ? 'שומר…' : 'שמירה ושליחה למאמן'}
                </button>
              )}
            </div>
          </div>
        )}
      </section>

      {exercise && <Progress key={`${exercise.ExerciseID}-${side}-${checks.length}`} checks={checks} levels={levels} templateKey={exercise.TemplateKey} />}
    </main>
  )
}

function Progress({ checks, levels, templateKey }: { checks: FormCheck[]; levels: FormLevel[]; templateKey: string }) {
  const t = getTemplate(templateKey)
  const [from, setFrom] = useState(0)
  if (!checks.length) return <p className="text-sm text-muted mt-8">עדיין אין מדידות שמורות בתרגיל הזה.</p>

  const latest = checks[checks.length - 1], first = checks[Math.min(from, checks.length - 1)]
  const mainKey = latest.FormCheckMeasurements[0]?.MetricKey
  const val = (c: FormCheck, k = mainKey) => c.FormCheckMeasurements.find(m => m.MetricKey === k)?.ValueDeg
  const curLevel = levels.findIndex(l => l.LevelID === latest.LevelID)

  return (
    <section className="mt-10 border-t-2 border-fg pt-4">
      <h2 className="text-xl font-bold">ההתקדמות שלי</h2>

      {levels.length > 0 && (
        <ol className="flex gap-1 mt-3" aria-label="רמות">
          {levels.map((l, i) => (
            <li key={l.LevelID} className={`flex-1 text-center text-xs rounded-lg py-2 px-1 border ${i === curLevel ? 'border-accent text-accent font-semibold bg-raised' : i < curLevel ? 'border-line text-fg-3 bg-surface' : 'border-line text-faint'}`}>
              {l.Name}
            </li>
          ))}
        </ol>
      )}

      {checks.length > 1 && (
        <div className="mt-4">
          <label className="text-sm text-fg-3 flex items-center gap-2 mb-2">משווה את
            <select value={from} onChange={e => setFrom(Number(e.target.value))} className="min-h-11 bg-raised border border-line rounded-lg px-2 text-fg text-base">
              {checks.slice(0, -1).map((c, i) => <option key={c.FormCheckID} value={i}>{fmtDate(c.CapturedAt)}</option>)}
            </select>
            לאחרונה
          </label>
          <GhostOverlay before={{ keypoints: first.Keypoints, aspect: first.ImageAspect }} after={{ keypoints: latest.Keypoints, aspect: latest.ImageAspect }}
            labels={[fmtDate(first.CapturedAt), fmtDate(latest.CapturedAt)]} />
          {val(first) != null && val(latest) != null && (
            <p className="text-sm text-fg-2 mt-2">
              {t?.name}: {Math.round(Number(val(first)))}° ← <b className="text-accent">{Math.round(Number(val(latest)))}°</b>
            </p>
          )}
        </div>
      )}

      <ul className="mt-6 space-y-3">
        {[...checks].reverse().map((c, i, arr) => {
          const prev = arr[i + 1], v = val(c), pv = prev ? val(prev) : undefined
          const d = v != null && pv != null ? Math.round(Number(v) - Number(pv)) : null
          const S = STATUS[c.ReviewStatus]
          return (
            <li key={c.FormCheckID} className="bg-surface border border-line rounded-xl p-3 flex gap-3">
              <Thumb check={c} />
              <div className="min-w-0 flex-1">
                <p className="text-sm text-muted">{fmtDate(c.CapturedAt)}{levels.find(l => l.LevelID === c.LevelID) ? ` · ${levels.find(l => l.LevelID === c.LevelID)!.Name}` : ''}</p>
                <p className="text-lg font-semibold">{v != null ? `${Math.round(Number(v))}°` : '–'}
                  {d != null && d !== 0 && <span className="text-sm text-info ms-2">{d > 0 ? '▲' : '▼'} {Math.abs(d)}°</span>}
                </p>
                <p className={`text-sm flex items-center gap-1.5 ${S.cls}`}><S.Icon aria-hidden />{S.label}</p>
                {c.ReviewTags.length > 0 && <p className="flex flex-wrap gap-1 mt-1">{c.ReviewTags.map(tag => <span key={tag} className="text-xs bg-raised border border-line rounded px-1.5 py-0.5 text-fg-3">{tag}</span>)}</p>}
                {c.CoachNote && <p className="text-sm text-fg-2 mt-1">{c.CoachNote}</p>}
              </div>
            </li>
          )
        })}
      </ul>
    </section>
  )
}

function Thumb({ check }: { check: FormCheck }) {
  const [src, setSrc] = useState<string | null>(null)
  useEffect(() => { if (check.FileID) photoUrl(check.FileID).then(setSrc) }, [check.FileID])
  if (!src) return <div className="w-20 h-24 rounded-lg bg-raised shrink-0" />
  // eslint-disable-next-line @next/next/no-img-element
  return <img src={src} alt="" loading="lazy" className="w-20 h-24 object-cover rounded-lg shrink-0" />
}

const GUIDE: { title: string; steps: string[] }[] = [
  { title: 'צילום טוב', steps: [
    'מצלמים בדיוק מהצד, לא באלכסון. הטלפון בגובה האגן (ב-ATG בגובה הברך), ישר ולא מוטה.',
    'כל הגוף בתמונה, מהראש ועד כפות הרגליים, ובלי אנשים נוספים בפריים.',
    'בגדים צמודים ותאורה טובה עוזרים לזהות את המפרקים.',
    'מצלמים בנקודה הכי נמוכה של התרגיל, כשמחזיקים שם שנייה-שתיים.',
  ] },
  { title: 'העלאת התמונה', steps: [
    'בוחרים את התרגיל למעלה (וב-ATG גם איזו רגל קדימה, ואם יש גם רמה).',
    'לוחצים "העלאת תמונה" ובוחרים תמונה מהגלריה, או מצלמים במקום.',
    'בודקים שהנקודות הכחולות יושבות על המפרקים. נקודה שזזה? גוררים אותה באצבע למקום.',
    'לוחצים על כל זווית ברשימה כדי לראות על התמונה מה נמדד.',
    'לוחצים "שמירה ושליחה למאמן". התמונה נשמרת בתיקייה שלך והמאמן מקבל אותה לביקורת.',
  ] },
  { title: 'מתוך וידאו באייפון', steps: [
    'פותחים את הווידאו באפליקציית תמונות ועוצרים (Pause) בנקודה הכי נמוכה. אפשר לגרור לאט את פס הפריימים למטה כדי לדייק.',
    'מקישים פעם אחת על המסך כדי שהכפתורים ייעלמו.',
    'מצלמים מסך: כפתור הצד + הגברת עוצמה יחד (באייפון עם כפתור בית: כפתור הצד + כפתור הבית).',
    'בתצוגה המקדימה של צילום המסך אפשר לחתוך את השוליים, ואז "שמירה בתמונות".',
  ] },
  { title: 'מתוך וידאו באנדרואיד', steps: [
    'ב-Google Photos: פותחים את הווידאו, "עריכה", גוררים לפריים הנמוך ובוחרים "ייצוא פריים". נשמרת תמונה נקייה בלי צילום מסך.',
    'או: עוצרים בנקודה הנמוכה, מסתירים את הכפתורים ומצלמים מסך (כפתור ההפעלה + הנמכת עוצמה ברוב המכשירים).',
  ] },
]

function PhotoGuide() {
  return (
    <details className="mt-4 bg-surface border border-line rounded-xl">
      <summary className="cursor-pointer min-h-11 px-4 flex items-center font-semibold text-fg-2">איך מצלמים ומעלים (וגם מתוך וידאו)</summary>
      <div className="px-4 pb-4 space-y-4">
        {GUIDE.map(g => (
          <div key={g.title}>
            <h3 className="text-sm font-semibold text-accent">{g.title}</h3>
            <ol className="list-decimal ps-5 mt-1 space-y-1 text-sm text-fg-2">{g.steps.map(x => <li key={x}>{x}</li>)}</ol>
          </div>
        ))}
      </div>
    </details>
  )
}
