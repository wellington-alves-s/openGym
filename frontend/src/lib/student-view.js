// Reading another person's data: a trainer on a student's page. What the server sends is handed to
// the ordinary screens as a `view` and lives in memory only, never in the store, which syncs the
// document of whoever is signed in. A few things the screens read are module-level, not props (the
// exercise index, weight decimals, where a photo comes from); openStudentView points those at the
// student and its close() points them back.
import { DEF, useStore } from '../store/useStore.js'
import { isCatalogueId, registerGuestCustom } from './exercises.js'
import { setWeightDecimals } from './format.js'
import { setStudentViewOpen } from './student-view-open.js'
import { studentMediaPath } from './trainer-api.js'

// The student's own exercises get ids no catalogue or signed-in exercise has, here and wherever the
// data refers to one, so the index can hold both people's at once: the trainer's sync and watch go
// on reading their own. An id of neither (an exercise since deleted) is renamed too, or it could
// show one of the trainer's.
function withGuestIds(data) {
  const own = new Set((data?.customEx || []).map(e => String(e?.id)))
  const guest = id => (typeof id !== 'string' && typeof id !== 'number') || (isCatalogueId(String(id)) && !own.has(String(id)))
    ? id : 'guest:' + id
  const list = (v, fn) => (Array.isArray(v) ? v.map(x => (x && typeof x === 'object' ? fn(x) : x)) : v)
  const ref = x => (x && x.id != null ? { ...x, id: guest(x.id) } : x)
  const out = { ...data }
  const put = (k, fn) => { if (out[k]) out[k] = fn(out[k]) }
  put('customEx', v => list(v, ref))
  put('routines', v => list(v, r => (r.ex ? { ...r, ex: list(r.ex, ref) } : r)))
  put('workouts', v => list(v, w => ({
    ...w,
    ...(Array.isArray(w.prs) ? { prs: w.prs.map(guest) } : {}),
    ...(w.entries ? { entries: list(w.entries, e => ({
      ...ref(e), ...(e.target ? { target: ref(e.target) } : {}), ...(e.planned ? { planned: ref(e.planned) } : {}),
    })) } : {}),
  })))
  for (const k of ['exWeights', 'dbLoad', 'loadKind']) put(k, v => Object.fromEntries(Object.entries(v).map(([id, x]) => [guest(id), x])))
  return out
}

// A null or another type where the app's default is a list, a map or a value leaves the default: the
// screens rely on those. Where the default is null, or there is none, any value passes.
const kindOf = v => (Array.isArray(v) ? 'list' : v === null ? 'null' : typeof v)
const usable = data => Object.fromEntries(Object.entries(data || {})
  .filter(([k, v]) => DEF[k] == null || kindOf(v) === kindOf(DEF[k])))

/** GET /api/trainer/students/{id}/data as a view. Nothing in it comes from the signed-in store. */
export const studentView = (sid, { data, shares, linkedAt, versions }) =>
  ({ sid, S: { ...DEF, ...withGuestIds(usable(data)), active: null }, shares, linkedAt, versions })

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
