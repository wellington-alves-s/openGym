import { describe, expect, it } from 'vitest'
import { focusPhase, nextOpenUnit } from './focus-phase.js'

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
