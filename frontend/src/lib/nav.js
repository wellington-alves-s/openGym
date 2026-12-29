// Lets non-component modules (sheet flows) navigate. App registers the router's navigate.
let _nav = () => {}
export const setNav = fn => { _nav = fn }
// `opts` goes to the router as is ({ replace: true }).
export const nav = (to, opts) => (opts ? _nav(to, opts) : _nav(to))

// The route each history entry showed, by the router's index for it (App.jsx notes every one), so a
// back button that walks history (Settings) can say where it goes: the edge swipe back shows that
// page underneath while the finger moves (lib/edge-swipe-back.js).
const pathAt = new Map()
const idxNow = () => { try { return Number(globalThis.history?.state?.idx) || 0 } catch { return 0 } }
export const notePath = (path, key) => { pathAt.set(idxNow(), { path, key: key || null }) }
export const pathBefore = () => (idxNow() > 0 ? pathAt.get(idxNow() - 1)?.path || null : null)
/** The router key of the entry before this one, when it showed `path`: the page underneath an
 *  edge swipe back is that entry's page, and a view keyed on its entry (Settings' search) reads it. */
export const keyBefore = path => { const e = idxNow() > 0 ? pathAt.get(idxNow() - 1) : null; return e && e.path === path ? e.key : null }

// Where a trainer opened a student from (Home, or the list with its filters), for the arrow of that
// student's pages: tabs, gallery and plan come and go in between. In memory, so a reload or a direct
// address goes to the list.
let opened = null
export const openedStudentFrom = (sid, path) => { opened = { sid, path } }
export const studentBack = sid => (opened?.sid === sid ? opened.path : '/students')

// Every open sheet sits on a history entry of its own (Modals.jsx), and closing it walks back
// only while the page is still where the sheet opened. A sheet that closes and moves to another
// page at once left that entry behind: back from the new page landed on it, the same page with
// no sheet, and the next back seemed to do nothing. The new page takes the sheet's entry instead.
export const onSheetEntry = () => {
  try { return !!globalThis.history?.state?.openGymSheet } catch { return false }
}

export function closeThenNav(close, to, opts) {
  const replace = onSheetEntry()
  close()
  nav(to, replace ? { ...opts, replace: true } : opts)
}

// Closes every open sheet, then goes on. Each sheet has its own entry and Modals.jsx rewinds them
// all in one step, but only while the page has not moved: `fn` (a navigation) waits for that step.
// So it needs a rewind to fire: with none, the one-shot listener waits and fires on the next back.
export function closeAllThen(closeAll, fn) {
  if (!onSheetEntry()) { closeAll(); fn(); return }
  window.addEventListener('popstate', () => fn(), { once: true })
  closeAll()
}

// Into the workout screen: from the routine chooser (already #/workout) or from a sheet's entry,
// the session takes that entry, so one back leaves it rather than landing on itself.
export function navToWorkout() {
  const here = String(globalThis.location?.hash || '').startsWith('#/workout')
  nav('/workout', here || onSheetEntry() ? { replace: true } : undefined)
}
