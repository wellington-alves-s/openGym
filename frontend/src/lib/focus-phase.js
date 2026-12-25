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

/** The first unit after the current one with a set left, or null: unlike nextUnfinishedUnit it
 * never wraps round to an earlier one. */
export function nextOpenUnit(entries, units, cur) {
  const from = units.findIndex(unit => unit.includes(cur))
  return nextUnfinishedUnit(entries, units.slice(Math.max(0, from)), cur)
}
