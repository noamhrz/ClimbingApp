// lib/form-check/templates.ts
// Measuring templates for photo form checks. An exercise points at one template by
// Exercises."FormCheckTemplate" (set in the exercise editor). All templates are for photos taken from the side.
//
// Points are in image pixels, indexed like MediaPipe Pose (33 body points), plus:
//   TOE (33): tip of the front foot. Starts on the floor line at the ankle's height and can be dragged.

export type Pt = { x: number; y: number }
export type Side = 'Right' | 'Left'

export const TOE = 33
const IDX = {
  Left: { sh: 11, el: 13, wr: 15, hp: 23, kn: 25, an: 27, ft: 31 },
  Right: { sh: 12, el: 14, wr: 16, hp: 24, kn: 26, an: 28, ft: 32 },
} as const
type Leg = (typeof IDX)[Side]

const D = 180 / Math.PI
export const ang3 = (a: Pt, b: Pt, c: Pt) => {
  const v1 = [a.x - b.x, a.y - b.y], v2 = [c.x - b.x, c.y - b.y]
  const d = (v1[0] * v2[0] + v1[1] * v2[1]) / (Math.hypot(v1[0], v1[1]) * Math.hypot(v2[0], v2[1]) || 1)
  return Math.acos(Math.max(-1, Math.min(1, d))) * D
}
/** angle of a→b from straight up (0 = b directly above a) */
export const fromUp = (a: Pt, b: Pt) => Math.atan2(Math.abs(b.x - a.x), a.y - b.y) * D

/** How a metric is drawn on the photo */
export type Draw =
  | { t: 'angle'; a: number; b: number; c: number }   // arc at b between b→a and b→c
  | { t: 'flex'; a: number; b: number; c: number }    // dashed line continuing a→b past b, arc to c
  | { t: 'vert'; a: number; b: number }               // dashed vertical up from a, arc to a→b

export interface Metric { key: string; label: string; value: number; ref: string; draw: Draw }
export interface Flag { label: string; ok: boolean }
export interface Result { metrics: Metric[]; flags: Flag[]; usedPoints: number[] }

export interface Template {
  key: string
  name: string
  perSide: boolean            // the trainee chooses which leg is in front (HandSide)
  how: string[]
  caveat: string
  tags: string[]              // quick review tags for the coach
  needsToe: boolean
  /** the angles this template measures, for level targets in the editor */
  metricKeys: { key: string; label: string }[]
  measure(P: Pt[], o: { side: Side | null; cameraSide: Side }): Result
}

const mid = (a: Pt, b: Pt): Pt => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 })

/** Which side of the body faces the camera, by how sure the model is about each side */
export function cameraSideOf(vis: number[]): Side {
  const s = (L: Leg) => (vis[L.sh] ?? 0) + (vis[L.hp] ?? 0) + (vis[L.kn] ?? 0) + (vis[L.an] ?? 0)
  return s(IDX.Left) > s(IDX.Right) ? 'Left' : 'Right'
}

/** The leg whose ankle is further forward (toward where the knees point) */
export function frontLeg(P: Pt[]): Side {
  const hip = mid(P[23], P[24]), knees = mid(P[25], P[26])
  const f = Math.sign(knees.x - hip.x) || 1
  return (P[27].x - P[28].x) * f > 0 ? 'Left' : 'Right'
}

/** First position of the toe point: on the floor line through the ankle, under the detected foot tip */
export function initialToe(P: Pt[], leg: Side): Pt {
  const L = IDX[leg], an = P[L.an], kn = P[L.kn], hp = P[L.hp]
  const f = Math.sign(kn.x - hp.x) || 1
  const shin = Math.hypot(kn.x - an.x, kn.y - an.y)
  const dx = (P[L.ft].x - an.x) * f
  return { x: an.x + f * (dx > shin * 0.15 && dx < shin * 0.9 ? dx : shin * 0.45), y: an.y }
}

export const TEMPLATES: Record<string, Template> = {
  atg: {
    key: 'atg', name: 'ATG split squat', perSide: true, needsToe: true,
    metricKeys: [{ key: 'atg_knee', label: 'כיפוף ברך קדמית' }, { key: 'atg_ankle', label: 'קרסול קדמי (כף רגל–שוק)' }],
    how: ['רגל קדמית שטוחה על המשטח, עקב אחורי באוויר.', 'יורדים לעומק המרבי ועוצרים שם.', 'מצלמים בדיוק מהצד, בגובה הברך, כך ששתי כפות הרגליים בתמונה.'],
    caveat: 'הנקודה הצהובה היא קצה כף הרגל הקדמית. גררו אותה לקצה הנעל אם היא לא שם.',
    tags: ['עקב קדמי מתרומם', 'ברך קורסת פנימה', 'אגן מסתובב', 'גו נופל קדימה'],
    measure(P) {
      const fr = frontLeg(P), F = IDX[fr], hp = P[F.hp], kn = P[F.kn], an = P[F.an], toe = P[TOE]
      const f = Math.sign(kn.x - hp.x) || 1
      return {
        usedPoints: [F.sh, F.hp, F.kn, F.an, TOE, IDX[fr === 'Left' ? 'Right' : 'Left'].kn],
        metrics: [
          { key: 'atg_knee', label: 'כיפוף ברך קדמית', value: 180 - ang3(hp, kn, an), ref: 'ATG מלא: בדרך כלל 135° ומעלה', draw: { t: 'flex', a: F.hp, b: F.kn, c: F.an } },
          { key: 'atg_ankle', label: 'קרסול קדמי (כף רגל–שוק)', value: ang3(kn, an, toe), ref: 'בעמידה כ-90°; ככל שקטנה יותר, הברך מתקדמת יותר', draw: { t: 'angle', a: F.kn, b: F.an, c: TOE } },
        ],
        flags: [{ label: 'הברך עוברת את קצה כף הרגל', ok: (kn.x - toe.x) * f > 0 }],
      }
    },
  },
  rdl: {
    key: 'rdl', name: 'Romanian deadlift', perSide: false, needsToe: false,
    metricKeys: [{ key: 'rdl_hip', label: 'כפיפת ירך' }, { key: 'rdl_knee', label: 'כיפוף ברך' }],
    how: ['יורדים עם גב ארוך עד הנקודה הנמוכה ביותר שבה הגב עדיין לא מתעגל.', 'מצלמים בדיוק מהצד, בגובה האגן.'],
    caveat: 'המודל לא רואה את עמוד השדרה. עיגול גב נבדק בעין, ויש לו תגית בביקורת.',
    tags: ['גב מתעגל', 'ברכיים כפופות מדי', 'משקל על הבהונות', 'מוט רחוק מהרגליים'],
    measure(P, o) {
      const S = IDX[o.cameraSide]
      return {
        usedPoints: [S.sh, S.wr, S.hp, S.kn, S.an],
        metrics: [
          { key: 'rdl_hip', label: 'כפיפת ירך (גו מול ירך)', value: 180 - ang3(P[S.sh], P[S.hp], P[S.kn]), ref: 'ככל שגבוה יותר, הציר עמוק יותר', draw: { t: 'flex', a: S.sh, b: S.hp, c: S.kn } },
          { key: 'rdl_knee', label: 'כיפוף ברך', value: 180 - ang3(P[S.hp], P[S.kn], P[S.an]), ref: 'ברך רכה: בדרך כלל 10°–25°', draw: { t: 'flex', a: S.hp, b: S.kn, c: S.an } },
        ],
        flags: [{ label: 'הידיים מתחת לברך', ok: P[S.wr].y > P[S.kn].y }],
      }
    },
  },
  sgm: {
    key: 'sgm', name: 'Seated good morning', perSide: false, needsToe: false,
    metricKeys: [{ key: 'sgm_trunk', label: 'הטיית הגו קדימה' }],
    how: ['יושבים עם גב ארוך ומטים את הגו קדימה עד הנקודה הנמוכה ביותר.', 'מצלמים בדיוק מהצד, בגובה האגן.'],
    caveat: '0° = גו זקוף, 90° = גו מקביל לרצפה.',
    tags: ['גב מתעגל', 'ראש נשמט', 'אגן נוטה אחורה'],
    measure(P, o) {
      const S = IDX[o.cameraSide]
      return {
        usedPoints: [S.sh, S.hp, S.kn],
        metrics: [{ key: 'sgm_trunk', label: 'הטיית הגו קדימה', value: fromUp(P[S.hp], P[S.sh]), ref: '90° = גו מקביל לרצפה', draw: { t: 'vert', a: S.hp, b: S.sh } }],
        flags: [],
      }
    },
  },
  pancake_standing: {
    key: 'pancake_standing', name: 'Standing pancake', perSide: false, needsToe: false,
    metricKeys: [{ key: 'pcs_trunk', label: 'הטיית הגו קדימה' }],
    how: ['עומדים ברגליים פתוחות לצדדים ומטים את הגו קדימה ולמטה עד הסוף.', 'מצלמים בדיוק מהצד, בגובה האגן.'],
    caveat: '90° = גו מקביל לרצפה; מעל 90° הראש נמוך מהאגן.',
    tags: ['גב מתעגל', 'ברכיים כפופות', 'משקל על העקבים'],
    measure(P, o) {
      const S = IDX[o.cameraSide]
      return {
        usedPoints: [S.sh, S.wr, S.hp, S.kn, S.an],
        metrics: [{ key: 'pcs_trunk', label: 'הטיית הגו קדימה', value: fromUp(P[S.hp], P[S.sh]), ref: '90° = מקביל לרצפה; מעל 90° = הראש נמוך מהאגן', draw: { t: 'vert', a: S.hp, b: S.sh } }],
        flags: [{ label: 'הידיים מגיעות לרצפה', ok: P[S.wr].y >= P[S.an].y - Math.abs(P[S.an].y - P[S.kn].y) * 0.15 }],
      }
    },
  },
}

export const getTemplate = (key: string | null | undefined): Template | null => (key && TEMPLATES[key]) || null
export const legIndex = IDX
