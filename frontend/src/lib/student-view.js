// Reading another person's data: a trainer on a student's page. What the server sends is handed to
// the ordinary screens as a `view` and lives in memory only, never in the store, which syncs the
// document of whoever is signed in. A few things the screens read are module-level, not props (the
// exercise index, weight decimals, where a photo comes from); openStudentView points those at the
// student and its close() points them back.
import { DEF, useStore } from '../store/useStore.js'
import { registerGuestCustom } from './exercises.js'
import { setWeightDecimals } from './format.js'
import { setStudentViewOpen } from './student-view-open.js'
import { studentMediaPath } from './trainer-api.js'

/** GET /api/trainer/students/{id}/data as a view. Nothing in it comes from the signed-in store. */
export const studentView = (sid, { data, shares, linkedAt, versions }) =>
  ({ sid, S: { ...DEF, ...data, active: null }, shares, linkedAt, versions })

/** The state a screen shows: the view's, else the signed-in person's. */
export const useViewS = view => useStore(s => (view ? view.S : s.S))

// The latest openStudentView, one object per call.
let current = null

/**
 * Call it before the student's screens first render (as the data arrives, not in an effect of the
 * page around them: they read the index while rendering, and their effects run first). Returns
 * close(), which does nothing once a newer view has been opened.
 */
export function openStudentView(view) {
  const mine = current = { sid: view.sid }
  setStudentViewOpen(true)
  registerGuestCustom(view.S.customEx)
  setWeightDecimals(view.S.wdec)
  return () => {
    if (current !== mine) return
    current = null
    registerGuestCustom([])
    setWeightDecimals(useStore.getState().S.wdec)
    setStudentViewOpen(false)
  }
}

/** Where a file comes from while a view is open, whoever it turns out to belong to; else null. */
export const remoteMediaPath = hash => (current ? studentMediaPath(current.sid, hash) : null)
