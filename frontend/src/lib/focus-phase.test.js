import { describe, expect, it } from 'vitest'
import { afterCountdown, focusPhase, nextOpenUnit } from './focus-phase.js'

describe('focusPhase', () => {
  it('ranks the phases', () => {
    expect(focusPhase({ work: {}, timer: { kind: 'prep' } })).toBe('hold')
    expect(focusPhase({ timer: { kind: 'prep' } })).toBe('prep')
    expect(focusPhase({ timer: { kind: 'switch' }, workAt: 1 })).toBe('rest')
    expect(focusPhase({ timer: { left: 5 }, allDone: true })).toBe('rest')
    expect(focusPhase({ timer: { ready: true }, allDone: true })).toBe('end')
    expect(focusPhase({ allDone: true, editing: true })).toBe('idle')
    expect(focusPhase({ workAt: 1 })).toBe('work')
    expect(focusPhase({ timer: { ready: true } })).toBe('idle')
  })
})

describe('afterCountdown', () => {
  const rest = { kind: 'rest', at: 1000 }, prep = { kind: 'prep', at: 1000 }
  const base = { over: rest, now: 1500, mode: 'reps', prepSec: 5, autoHold: false }
  it('decides what follows a countdown', () => {
    expect(afterCountdown(base)).toBe('prep')
    expect(afterCountdown({ ...base, prepSec: 0 })).toBe('work')
    expect(afterCountdown({ ...base, now: 60000 })).toBe('work')
    expect(afterCountdown({ ...base, mode: 'time' })).toBe('none')
    expect(afterCountdown({ ...base, mode: 'time', autoHold: true })).toBe('prep')
    expect(afterCountdown({ ...base, mode: 'time', autoHold: true, prepSec: 0 })).toBe('hold')
    expect(afterCountdown({ ...base, mode: 'time', autoHold: true, now: 60000 })).toBe('none')
    expect(afterCountdown({ ...base, mode: 'cardio' })).toBe('none')
    expect(afterCountdown({ ...base, over: prep })).toBe('work')
  })
  it('starts a hold after its own prep only, and only while someone is there', () => {
    const hold = { ...base, over: prep, mode: 'time', autoHold: true }
    expect(afterCountdown(hold)).toBe('none')
    expect(afterCountdown({ ...hold, holdAsked: true })).toBe('hold')
    expect(afterCountdown({ ...hold, holdAsked: true, now: 4001 })).toBe('none')
  })
})

describe('nextOpenUnit', () => {
  const e = (...done) => ({ sets: done.map(d => ({ done: d })) })
  it('is the first unit after the current one with an open set, and never wraps', () => {
    const entries = [e(false), e(false), e(true), e(true), e(true, false)]
    const units = [[0], [1], [2], [3, 4]]
    expect(nextOpenUnit(entries, units, 0)).toEqual([1])
    expect(nextOpenUnit(entries, units, 1)).toEqual([3, 4])
    expect(nextOpenUnit(entries, units, 4)).toBeNull()
  })
})
