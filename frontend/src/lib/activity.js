// The numbers of the Activities screen: totals per period, and where the sets went. A period is
// the `days` calendar days ending at `today` (an ISO day the caller passes), both ends included.
import { workoutDay, workoutDuration, workSetsDone, completedRepsOf, sessionVolume } from './history.js'
import { isWarmupRow } from './workout-model.js'
import { loadOfWorkouts, rankOf } from './muscles.js'
import { EXIDX, CATEGORIES } from './exercises.js'
import { isoOf } from './format.js'

const addDays = (iso, n) => { const d = new Date(iso + 'T12:00:00'); d.setDate(d.getDate() + n); return isoOf(d) }

export function workoutsInPeriod(workouts, days, today) {
  const from = addDays(today, 1 - days)
  return (workouts || []).filter(w => { const d = workoutDay(w); return d !== null && d >= from && d <= today })
}

const zero = () => ({ time: 0, sets: 0, reps: 0, volume: 0 })

export const numbersOf = (w, S) => ({
  time: workoutDuration(w),
  sets: workSetsDone(w),
  reps: (w.entries || []).reduce((n, e) => n + (e.sets || []).reduce((m, s) => m + (isWarmupRow(s) ? 0 : completedRepsOf(s)), 0), 0),
  volume: sessionVolume(w, S),
})

/** `prev` is the same length of days right before; `daily` runs from the oldest day to `today`. */
export function periodTotals(S, days, today) {
  const dates = Array.from({ length: days }, (_, i) => addDays(today, i + 1 - days))
  const daily = Object.fromEntries(Object.keys(zero()).map(k => [k, dates.map(() => 0)]))
  const out = { ...zero(), daily, prev: zero(), from: dates[0], to: today }
  for (const w of workoutsInPeriod(S.workouts, days, today)) {
    const i = dates.indexOf(workoutDay(w))
    for (const [k, v] of Object.entries(numbersOf(w, S))) { out[k] += v; daily[k][i] += v }
  }
  for (const w of workoutsInPeriod(S.workouts, days, addDays(today, -days))) {
    for (const [k, v] of Object.entries(numbersOf(w, S))) out.prev[k] += v
  }
  return out
}

/** Share of the period's load per muscle region, largest first; `pct` is not rounded. */
export function regionShare(workouts, days, today) {
  const load = loadOfWorkouts(workoutsInPeriod(workouts, days, today))
  const { worked } = rankOf(load)
  const total = worked.reduce((n, m) => n + load[m], 0)
  return worked.map(muscle => ({ muscle, pct: load[muscle] / total * 100 }))
}

/** Work sets per exercise type, in catalogue order with 'other' last. */
export function kindShare(workouts, days, today) {
  const count = {}
  let total = 0
  for (const w of workoutsInPeriod(workouts, days, today)) {
    for (const entry of w.entries || []) {
      const sets = workSetsDone({ entries: [entry] })
      const cat = EXIDX[entry.id]?.cat
      const kind = CATEGORIES.includes(cat) ? cat : 'other'
      count[kind] = (count[kind] || 0) + sets
      total += sets
    }
  }
  return [...CATEGORIES, 'other'].filter(kind => count[kind])
    .map(kind => ({ kind, sets: count[kind], pct: count[kind] / total * 100 }))
}

/** The change against the previous period in whole percent, or null with nothing to compare. */
export const deltaPct = (now, prev) => (prev ? Math.round((now - prev) / prev * 100) : null)
