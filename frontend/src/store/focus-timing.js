// Keeps the time a countdown took (useUI.restOver) in the running session, for the set it came
// before: S.active.timing (lib/set-timing.js). Only a live session in the Focus layout measures.
// It lives outside the workout screen, so a rest that ends while the app is elsewhere counts too.
import { applyRestOver } from '../lib/set-timing.js'
import { useStore } from './useStore.js'
import { useUI } from './useUI.js'

const bank = over => {
  if (!over) return
  const { S, update } = useStore.getState()
  const A = S?.active
  if (!A || A.editingWorkoutId || A.backfill || (A.workoutView || S.workoutView) !== 'focus') return
  update(s => { s.active.timing = applyRestOver(s.active.timing, over) })
}

// One that ended before this was loaded: a rest that ran out while the app was closed.
bank(useUI.getState().restOver)
// `?.`: a test that stubs the UI store has no subscribe, as with setUI in views/Workout.jsx.
useUI.subscribe?.((s, prev) => { if (s.restOver !== prev.restOver) bank(s.restOver) })
