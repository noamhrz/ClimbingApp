// lib/form-check/points.ts
// Converting points between the stored form (0..1 of the photo) and canvas pixels,
// and measuring a template on them.

import { getTemplate, initialToe, frontLeg, cameraSideOf, TOE, type Pt, type Result, type Side } from './templates'
import type { Landmark } from './pose'

export const toPixels = (kp: number[][], w: number, h: number): Pt[] => kp.map(([x, y]) => ({ x: x * w, y: y * h }))
export const toStored = (P: Pt[], w: number, h: number): number[][] =>
  P.map(p => [Math.round((p.x / w) * 10000) / 10000, Math.round((p.y / h) * 10000) / 10000])

/** Landmarks from the model → pixel points with the toe point added, plus the side facing the camera */
export function fromLandmarks(lm: Landmark[], w: number, h: number): { points: Pt[]; cameraSide: Side } {
  const P: Pt[] = lm.slice(0, 33).map(p => ({ x: p.x * w, y: p.y * h }))
  P[TOE] = initialToe(P, frontLeg(P))
  return { points: P, cameraSide: cameraSideOf(lm.map(p => p.visibility ?? 0)) }
}

export function measure(templateKey: string, P: Pt[], side: Side | null, cameraSide: Side): Result | null {
  const t = getTemplate(templateKey)
  if (!t || P.length < 34) return null
  try { return t.measure(P, { side, cameraSide }) } catch { return null }
}
