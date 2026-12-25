// What the Focus layout's panel is showing, and which exercise comes after the one on screen.
import { nextUnfinishedUnit } from './supersetFlow.js'

/** 'hold' | 'prep' | 'rest' | 'end' | 'work' | 'idle', the first that applies. `work` and `timer`
 * are useUI's; a rest that only shows Ready has nothing left to count, so it is no rest here.
 * `workAt` is when the set under way began. */
export function focusPhase({ work, timer, allDone, editing, workAt }) {
  if (work) return 'hold'
  if (timer && !timer.ready) return timer.kind === 'prep' ? 'prep' : 'rest'
  if (allDone && !editing) return 'end'
  return workAt ? 'work' : 'idle'
}

// A countdown heard of this long after its end ran out with nobody looking: nothing starts on its own.
export const LATE_MS = 3000

/** What follows a countdown that ended (`over`: `{ kind, at }`) for the set on screen: 'prep' |
 * 'work' | 'hold' | 'none'. A hold ticks its set when it ends, so one starts by itself only when
 * the person is there and asked for it: `autoHold`, or `holdAsked`, the prep before that very set. */
export function afterCountdown({ over, now, mode, prepSec, autoHold, holdAsked }) {
  if (mode === 'cardio') return 'none'
  const late = now - over.at > LATE_MS
  const hold = mode === 'time'
  if (over.kind === 'prep') return !hold ? 'work' : holdAsked && !late ? 'hold' : 'none'
  if (hold && (!autoHold || late)) return 'none'
  if (prepSec > 0 && !late) return 'prep'
  return hold ? 'hold' : 'work'
}

/** The first unit after the current one with a set left, or null: unlike nextUnfinishedUnit it
 * never wraps round to an earlier one. */
export function nextOpenUnit(entries, units, cur) {
  const from = units.findIndex(unit => unit.includes(cur))
  return nextUnfinishedUnit(entries, units.slice(Math.max(0, from)), cur)
}
