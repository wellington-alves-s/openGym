// The numbers of one workout, running or saved: progress, calories, the fatigue of what it trained.
// Reps and volume are not here: numbersOf(record, S) in activity.js is the one count.
import { buildCompletedWorkout } from './finish-workout.js'
import { setsDoneActive, setUnitsTotal, modeOf } from './history.js'
import { EXIDX, isCustomEx } from './exercises.js'
import { MUSCLES, exerciseMuscleSnapshot, loadOfWorkouts } from './muscles.js'
import { fatigueOf, profileBodyweightKg, LB_TO_KG } from './recovery.js'
import { keyOf } from './session-edit.js'
import { entryProgress } from './exercise-chips.js'

// 2024 Compendium of Physical Activities: 02054 (resistance training) and 02060 (gym exercise).
const STRENGTH_MET = 3.5
const CARDIO_MET = 5.5

/** An entry's muscles to store: the custom exercise's, else the ones it already carries (a saved
 * workout being edited, whose custom exercise may be deleted by now). */
export const snapshotFor = e => isCustomEx(EXIDX[e.id]) ? exerciseMuscleSnapshot(EXIDX[e.id]) : e.muscleSnapshot || null

/** The running session as the record finishing it at `now` would save. */
export const liveRecord = (A, now) => buildCompletedWorkout(A, { end: now, snapshotFor })

/** Set units as the workout header counts them: a per-side set is two. `exDone` is by the chips'
 * rule, where a skipped warm-up does not hold an exercise back. */
export function progressOf(entries) {
  const each = (entries || []).map(e => ({ id: e.id, done: setsDoneActive({ entries: [e] }), total: setUnitsTotal([e]) }))
  const done = each.reduce((n, e) => n + e.done, 0)
  const total = setUnitsTotal(entries)
  return {
    done,
    total,
    pct: total ? Math.round(done / total * 100) : 0,
    exDone: (entries || []).filter(e => entryProgress(e) === 'done').length,
    exTotal: each.length,
    exercises: each.filter(e => e.done),
  }
}

export const cardioMinutes = w => (w?.entries || [])
  .filter(e => modeOf({ ...e.target, id: e.id }) === 'cardio')
  .reduce((n, e) => n + (e.sets || []).reduce((m, s) => m + (s.done ? Number(s.min) || 0 : 0), 0), 0)

export function weightKgFor(w, S) {
  const bw = Number(w?.bw)
  if (bw > 0) return S.unit === 'lb' ? bw * LB_TO_KG : bw
  return profileBodyweightKg(S)
}

/** Estimated kcal, or null without a body weight or any time to count. */
export function caloriesOf(w, { durationMs, kg }) {
  const cardio = cardioMinutes(w)
  const strength = Math.max(0, (Number(durationMs) || 0) / 60000 - cardio)
  if (!(kg > 0) || !(strength + cardio)) return null
  return Math.round((STRENGTH_MET * strength + CARDIO_MET * cardio) * 3.5 * kg / 200)
}

/** Fatigue of the muscles `record` trained, largest first. `workouts` already holds `record`. */
export function trainedFatigue(workouts, record, now, opts) {
  const load = loadOfWorkouts([record])
  const fatigue = fatigueOf(workouts, now, opts)
  return MUSCLES.filter(m => load[m] > 0)
    .map(muscle => ({ muscle, pct: Math.round(Math.min(1, Math.max(0, fatigue[muscle])) * 100) }))
    .sort((a, b) => b.pct - a.pct)
}

/** History without the record the session edits or replaces, so it is not counted twice. */
export function historyWithout(workouts, A) {
  const key = A?.editingWorkoutId ?? A?.backfill?.replaceId
  return key == null ? workouts : workouts.filter(w => keyOf(w) !== key)
}
