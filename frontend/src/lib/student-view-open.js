// Whether a student's page is open (lib/student-view.js). On its own, without the store, because
// the store imports some of the modules that ask. While it is open the weight decimals are the
// student's and the exercise index holds theirs too, so whatever writes the trainer's log outside
// the app (Apple Health, the widgets, the watch, the Lock Screen) asks as it builds, and catches up
// on close.
let open = false
const listeners = new Set()

export const studentViewOpen = () => open

/** Runs `fn` each time the last view closes, the trainer's own index in place again. Returns the unsubscribe. */
export function onStudentViewClose(fn) { listeners.add(fn); return () => { listeners.delete(fn) } }

/** For lib/student-view.js only: true before it changes anything, false once it has put it all back. */
export function setStudentViewOpen(v) {
  open = v
  if (!v) for (const fn of [...listeners]) { try { fn() } catch { /* one writer's trouble is not the next one's */ } }
}
