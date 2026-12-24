'use client'

// Two skeletons on top of each other: an earlier check in grey and a later one in orange.
// Both are moved so the hips meet and scaled to the same thigh length, and turned to face
// the same way, so the difference in depth shows at a glance.

import type { Pt } from '@/lib/form-check/templates'

const SEG: [number, number][] = [[11, 23], [12, 24], [23, 24], [11, 12], [11, 13], [13, 15], [12, 14], [14, 16], [23, 25], [25, 27], [24, 26], [26, 28], [7, 11], [8, 12]]

export interface GhostPose { keypoints: number[][]; aspect: number }

function normalize(g: GhostPose): Pt[] {
  const P = g.keypoints.map(([x, y]) => ({ x: x * g.aspect, y }))
  const hip = { x: (P[23].x + P[24].x) / 2, y: (P[23].y + P[24].y) / 2 }
  const knee = { x: (P[25].x + P[26].x) / 2, y: (P[25].y + P[26].y) / 2 }
  const thigh = Math.hypot(knee.x - hip.x, knee.y - hip.y) || 1
  const flip = Math.sign(knee.x - hip.x) < 0 ? -1 : 1   // everyone faces the same way
  return P.map(p => ({ x: ((p.x - hip.x) / thigh) * flip, y: (p.y - hip.y) / thigh }))
}

export default function GhostOverlay({ before, after, labels }: { before: GhostPose; after: GhostPose; labels: [string, string] }) {
  const A = normalize(before), B = normalize(after)
  const all = [...A, ...B].filter((_, i) => SEG.some(s => s.includes(i % A.length)))
  const xs = all.map(p => p.x), ys = all.map(p => p.y)
  const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys)
  const pad = 0.4, W = x1 - x0 + pad * 2, H = y1 - y0 + pad * 2
  const T = (p: Pt) => [(p.x - x0 + pad).toFixed(3), (p.y - y0 + pad).toFixed(3)]
  const skel = (P: Pt[], color: string, w: number, op: number) => (
    <g stroke={color} strokeWidth={w} strokeLinecap="round" opacity={op}>
      {SEG.map(([i, j]) => { const [a, b] = T(P[i]), [c, d] = T(P[j]); return <line key={`${i}-${j}`} x1={a} y1={b} x2={c} y2={d} /> })}
      <circle cx={T(P[0])[0]} cy={T(P[0])[1]} r={w * 2.2} fill={color} stroke="none" />
    </g>
  )
  return (
    <figure className="bg-surface border border-line rounded-xl p-3">
      <svg viewBox={`0 0 ${W.toFixed(3)} ${H.toFixed(3)}`} className="w-full h-auto max-h-80" role="img" aria-label={`השוואת תנוחה: ${labels[0]} מול ${labels[1]}`}>
        {skel(A, '#8A8379', 0.09, 0.9)}
        {skel(B, '#E0763A', 0.11, 1)}
      </svg>
      <figcaption className="flex justify-center gap-4 text-xs text-muted mt-2">
        <span className="flex items-center gap-1.5"><span className="inline-block w-3 h-1 rounded bg-faint" />{labels[0]}</span>
        <span className="flex items-center gap-1.5"><span className="inline-block w-3 h-1 rounded bg-accent" />{labels[1]}</span>
      </figcaption>
    </figure>
  )
}
