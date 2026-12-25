// Time measured per set, in optional whole seconds on the row: the preparation countdown before
// it, the lifting (reps only) and the rest before it. Times in `timing` and `timer` are ms.
import { modeForSet } from './workout-model.js'

export const TIME_KEYS = ['tPrep', 'tWork', 'tRest']
export const WORK_MAX_SEC = 300 // longer than this is a phone left aside, not a set

const since = (from, to) => Math.max(0, to - from) || 0

/** What the set ticked at `now` takes: banked countdowns, plus the one still running. */
export function tickTimes({ timing, timer, now, mode }) {
  const running = timer && !timer.ready && timer.startedAt ? timer : null
  const live = running ? since(running.startedAt, now) : 0
  const prep = running?.kind === 'prep'
  // A countdown still running (a reopened rest) would overlap the lifting, so none is counted.
  const work = mode === 'reps' && !running && timing?.workAt ? since(timing.workAt, now) : 0
  // Heard of late, the tick may come before the last countdown's end: what ran after it is not its.
  let over = since(now, timing?.over?.at ?? timing?.workAt ?? now)
  const banked = ms => { const cut = Math.min(ms || 0, over); over -= cut; return (ms || 0) - cut }
  const ms = {
    tPrep: banked(timing?.prepMs) + (prep ? live : 0),
    tWork: work > WORK_MAX_SEC * 1000 ? 0 : work,
    tRest: banked(timing?.restMs) + (prep ? 0 : live),
  }
  const out = {}
  for (const k of TIME_KEYS) {
    const sec = Math.round(ms[k] / 1000)
    if (sec > 0) out[k] = sec
  }
  return out
}

/** Adds to what the row already has (the two sides of one set). Mutates. */
export function addTimes(row, times) {
  for (const k of TIME_KEYS) if (times[k]) row[k] = (row[k] || 0) + times[k]
}

export function clearTimes(row) {
  for (const k of TIME_KEYS) delete row[k]
}

/** Banks a countdown that just ended (`{ kind, startedAt, at }`) into a new `timing`. */
export function applyRestOver(timing, { kind, startedAt, at }) {
  const over = kind === 'prep' ? 'prep' : 'rest'
  const key = over === 'prep' ? 'prepMs' : 'restMs'
  return { ...timing, [key]: (timing?.[key] || 0) + since(startedAt, at), over: { kind: over, at } }
}

/** `timing` without what belongs to the exercise on screen (the set under way, the hold a countdown
 *  is for, an ended countdown before it), for when another one takes its place. */
export function dropMarks({ workAt, hold, over, ...bank }) {
  return over && over.kind !== 'prep' ? { ...bank, over } : bank
}

/** A workout's duration as preparation, execution, rest and everything else, in seconds.
 *  Null when no set was measured. */
export function timeSplit(w, durationMs) {
  let prep = 0, exec = 0, rest = 0, measured = false
  for (const entry of w?.entries || []) {
    for (const s of entry.sets || []) {
      if (TIME_KEYS.some(k => s[k])) measured = true
      prep += s.tPrep || 0
      exec += s.tWork || 0
      rest += s.tRest || 0
      if (!s.done) continue
      const mode = modeForSet(s, entry.target)
      if (mode === 'time') exec += Number(s.sec) || 0
      else if (mode === 'cardio') exec += (Number(s.min) || 0) * 60
    }
  }
  if (!measured) return null
  exec = Math.round(exec)
  const duration = Math.round((durationMs || 0) / 1000)
  return { prep, exec, rest, other: Math.max(0, duration - prep - exec - rest), total: Math.max(duration, prep + exec + rest) }
}
