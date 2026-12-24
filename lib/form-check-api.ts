// lib/form-check-api.ts
// Form checks (photo + joints + angles + coach review). Tables: supabase/migrations/20261224_form_checks.sql

import { supabase } from './supabaseClient'

export interface FormCheckExercise { ExerciseID: number; TemplateKey: string; Name: string }
export interface FormLevel { LevelID: number; ExerciseID: number; LevelOrder: number; Name: string; TargetMetricKey: string | null; TargetValue: number | null; TargetDirection: 'max' | 'min' }
export interface FormMeasurement { MetricKey: string; ValueDeg: number; AutoValueDeg: number | null; Adjusted: boolean }
export type ReviewStatus = 'pending' | 'approved' | 'needs_work'

export interface FormCheck {
  FormCheckID: number
  Email: string
  ExerciseID: number
  LevelID: number | null
  HandSide: 'Right' | 'Left' | null
  CalendarID: number | null
  FileID: number | null
  Keypoints: number[][]
  ImageAspect: number
  CameraSide: 'Right' | 'Left' | null
  CreatedBy: string
  AdjustedBy: string | null
  ReviewStatus: ReviewStatus
  ReviewTags: string[]
  CoachNote: string | null
  ReviewedBy: string | null
  ReviewedAt: string | null
  CapturedAt: string
  FormCheckMeasurements: FormMeasurement[]
}

/** Exercises that have a form-check template set in the exercise editor */
export async function getFormCheckExercises(): Promise<FormCheckExercise[]> {
  const { data, error } = await supabase
    .from('Exercises')
    .select('ExerciseID, Name, FormCheckTemplate')
    .not('FormCheckTemplate', 'is', null)
    .eq('Status', 'Active')
    .order('Name')
  if (error) throw error
  return (data ?? []).map(r => ({ ExerciseID: r.ExerciseID as number, TemplateKey: r.FormCheckTemplate as string, Name: r.Name as string }))
}

export async function getLevels(exerciseId: number): Promise<FormLevel[]> {
  const { data, error } = await supabase
    .from('FormProgressionLevels')
    .select('*')
    .eq('ExerciseID', exerciseId)
    .order('LevelOrder')
  if (error) throw error
  return data ?? []
}

export type LevelDraft = Omit<FormLevel, 'LevelID' | 'ExerciseID' | 'LevelOrder'> & { LevelID?: number }

/** Replace an exercise's levels with the given list, in this order. Removed levels are deleted
 *  (checks that were on them keep their photo and angles, with no level). */
export async function saveLevels(exerciseId: number, levels: LevelDraft[]): Promise<FormLevel[]> {
  const current = await getLevels(exerciseId)
  const keep = new Set(levels.map(l => l.LevelID).filter(Boolean))
  const gone = current.filter(l => !keep.has(l.LevelID)).map(l => l.LevelID)
  if (gone.length) {
    const { error } = await supabase.from('FormProgressionLevels').delete().in('LevelID', gone)
    if (error) throw error
  }
  // move the kept ones out of the way first, so the new order never collides with (ExerciseID, LevelOrder)
  const kept = current.filter(l => keep.has(l.LevelID))
  for (const [i, l] of kept.entries()) {
    const { error } = await supabase.from('FormProgressionLevels').update({ LevelOrder: -1 - i }).eq('LevelID', l.LevelID)
    if (error) throw error
  }
  for (const [i, l] of levels.entries()) {
    const row = {
      ExerciseID: exerciseId, LevelOrder: i + 1, Name: l.Name.trim(),
      TargetMetricKey: l.TargetMetricKey || null, TargetValue: l.TargetValue ?? null, TargetDirection: l.TargetDirection,
    }
    const { error } = l.LevelID
      ? await supabase.from('FormProgressionLevels').update(row).eq('LevelID', l.LevelID)
      : await supabase.from('FormProgressionLevels').insert(row)
    if (error) throw error
  }
  return getLevels(exerciseId)
}

export async function listChecks(email: string, exerciseId: number): Promise<FormCheck[]> {
  const { data, error } = await supabase
    .from('FormChecks')
    .select('*, FormCheckMeasurements(MetricKey, ValueDeg, AutoValueDeg, Adjusted)')
    .eq('Email', email)
    .eq('ExerciseID', exerciseId)
    .order('CapturedAt', { ascending: true })
  if (error) throw error
  return (data ?? []) as FormCheck[]
}

/** Checks waiting for review. RLS returns only the coach's own trainees (or everyone, for admin). */
export async function listPendingChecks(): Promise<FormCheck[]> {
  const { data, error } = await supabase
    .from('FormChecks')
    .select('*, FormCheckMeasurements(MetricKey, ValueDeg, AutoValueDeg, Adjusted)')
    .eq('ReviewStatus', 'pending')
    .order('CapturedAt', { ascending: true })
  if (error) throw error
  return (data ?? []) as FormCheck[]
}

export interface NewFormCheck {
  Email: string
  ExerciseID: number
  LevelID: number | null
  HandSide: 'Right' | 'Left' | null
  CalendarID?: number | null
  FileID: number | null
  Keypoints: number[][]
  ImageAspect: number
  CameraSide: 'Right' | 'Left'
  CreatedBy: string
  AdjustedBy: string | null
}

export async function saveCheck(check: NewFormCheck, measurements: FormMeasurement[]): Promise<number> {
  const { data, error } = await supabase.from('FormChecks').insert(check).select('FormCheckID').single()
  if (error) throw error
  const id = data.FormCheckID as number
  if (measurements.length) {
    const { error: mErr } = await supabase
      .from('FormCheckMeasurements')
      .insert(measurements.map(m => ({ ...m, FormCheckID: id })))
    if (mErr) throw mErr
  }
  return id
}

/** Coach moved points: replace the points and the values, keep each AutoValueDeg as it was first measured. */
export async function updateCheckPoints(id: number, keypoints: number[][], adjustedBy: string, values: { MetricKey: string; ValueDeg: number }[]) {
  const { error } = await supabase.from('FormChecks').update({ Keypoints: keypoints, AdjustedBy: adjustedBy }).eq('FormCheckID', id)
  if (error) throw error
  for (const v of values) {
    const { error: e } = await supabase.from('FormCheckMeasurements').update({ ValueDeg: v.ValueDeg, Adjusted: true }).eq('FormCheckID', id).eq('MetricKey', v.MetricKey)
    if (e) throw e
  }
}

export async function reviewCheck(id: number, review: { ReviewStatus: ReviewStatus; ReviewTags: string[]; CoachNote: string | null; ReviewedBy: string }) {
  const { error } = await supabase
    .from('FormChecks')
    .update({ ...review, ReviewedAt: new Date().toISOString() })
    .eq('FormCheckID', id)
  if (error) throw error
}

export async function deleteCheck(id: number) {
  const { error } = await supabase.from('FormChecks').delete().eq('FormCheckID', id)
  if (error) throw error
}
