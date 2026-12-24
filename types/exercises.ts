// types/exercises.ts
// UPDATED WITH isDuration SUPPORT

export interface Exercise {
  ExerciseID: number
  Name: string
  Description: string
  Category: string
  VideoURL?: string | null
  ImageURL?: string | null
  Status: 'Active' | 'Inactive'
  IsSingleHand: boolean
  isDuration: boolean
  is_dynamic: boolean
  dynamic_exercise_id?: number | null
  RoadmapCategoryID?: number | null
  FormCheckTemplate?: string | null   // form-check template (lib/form-check/templates.ts); null = none
  CreatedBy?: string
  CreatedAt?: string
  UpdatedAt?: string
}

export interface ExerciseFormData {
  Name: string
  Description: string
  Category: string
  VideoURL?: string
  ImageURL?: string
  IsSingleHand: boolean
  isDuration: boolean
  is_dynamic: boolean
  RoadmapCategoryID?: number | null
  FormCheckTemplate?: string | null
}

export interface ExerciseLog {
  ExerciseLogID?: number
  Email: string
  WorkoutID?: number
  CalendarID?: number
  ExerciseID: number
  SetNumber?: number
  RepsPlanned?: number
  RepsDone?: number       // Used when isDuration = false
  DurationSec?: number    // Used when isDuration = true
  WeightKG?: number
  RPE?: number
  IsSingleHand?: boolean
  HandSide?: 'Right' | 'Left' | 'Both' | null
  Completed: boolean
  Notes?: string
  CreatedAt?: string
  UpdatedAt?: string
}