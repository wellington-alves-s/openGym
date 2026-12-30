// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  assessmentStamp, clearAssessmentCache, readAssessmentCache, removeFromAssessmentCache,
  subscribeAssessments, writeAssessmentCache,
} from './assessment-cache.js'

const rec = (over = {}) => ({
  id: 'a1', date: '2026-01-10', profile: { sex: 'f' }, values: { weight: 70 }, note: '', concludedAt: 5, updatedAt: 5, ...over,
})
const KEY = 'gym_assessments_v1:u1'
const put = x => localStorage.setItem(KEY, typeof x === 'string' ? x : JSON.stringify(x))

afterEach(() => { vi.restoreAllMocks(); localStorage.clear() })

describe('assessment cache', () => {
  it('keeps one copy per account', () => {
    writeAssessmentCache('u1', [rec()])
    expect(readAssessmentCache('u1')).toEqual([rec()])
    expect(readAssessmentCache('u2')).toEqual([])
    clearAssessmentCache('u1')
    expect(localStorage.getItem(KEY)).toBeNull()
    expect(readAssessmentCache('u1')).toEqual([])
  })

  it('ignores a record off shape and keeps the others', () => {
    const bad = [
      null, 'x', [], rec({ id: 1 }), rec({ note: undefined }), rec({ date: '10/01/2026' }), rec({ date: ['2026-01-10'] }),
      rec({ concludedAt: null }), rec({ concludedAt: '5' }), rec({ profile: null }), rec({ profile: [] }),
      rec({ values: null }), rec({ values: [70] }), rec({ values: { weight: '70' } }), rec({ values: { weight: null } }),
    ]
    put([...bad, rec({ id: 'good' })])
    expect(readAssessmentCache('u1').map(r => r.id)).toEqual(['good'])
  })

  it('reads the same array until what is stored changes, broken or empty too', () => {
    const none = readAssessmentCache('u1')
    expect(readAssessmentCache('u1')).toBe(none)
    expect(readAssessmentCache(undefined)).toBe(none)
    put('{not json')
    expect(readAssessmentCache('u1')).toBe(none)
    put({ id: 'a1' })
    expect(readAssessmentCache('u1')).toBe(none)
    put([rec()])
    const one = readAssessmentCache('u1')
    expect(readAssessmentCache('u1')).toBe(one)
    put([rec(), rec({ id: 'a2' })])
    expect(readAssessmentCache('u1')).toHaveLength(2)
  })

  it('takes one record out', () => {
    writeAssessmentCache('u1', [rec(), rec({ id: 'a2' })])
    removeFromAssessmentCache('u1', 'a1')
    expect(readAssessmentCache('u1').map(r => r.id)).toEqual(['a2'])
  })

  it('taking out a record that is not there writes no copy', () => {
    const before = assessmentStamp('u1')
    removeFromAssessmentCache('u1', 'a1')
    expect(localStorage.getItem(KEY)).toBeNull()
    expect(assessmentStamp('u1')).not.toBe(before)
  })

  it('changes the stamp on every removal and clear, even of nothing', () => {
    const seen = [assessmentStamp('u1')]
    removeFromAssessmentCache('u1', 'not-there')
    seen.push(assessmentStamp('u1'))
    removeFromAssessmentCache('u1', 'not-there')
    seen.push(assessmentStamp('u1'))
    clearAssessmentCache('u1')
    seen.push(assessmentStamp('u1'))
    clearAssessmentCache('u1')
    seen.push(assessmentStamp('u1'))
    expect(new Set(seen).size).toBe(5)
  })

  it('tells subscribers of writes, removals, clears and another tab, until cancelled', () => {
    const fn = vi.fn()
    const stop = subscribeAssessments(fn)
    writeAssessmentCache('u1', [rec()])
    removeFromAssessmentCache('u1', 'a1')
    clearAssessmentCache('u1')
    window.dispatchEvent(new StorageEvent('storage', { key: KEY }))
    window.dispatchEvent(new StorageEvent('storage', { key: null }))
    window.dispatchEvent(new StorageEvent('storage', { key: 'gym_state_v1' }))
    expect(fn).toHaveBeenCalledTimes(5)
    stop()
    writeAssessmentCache('u1', [])
    window.dispatchEvent(new StorageEvent('storage', { key: KEY }))
    expect(fn).toHaveBeenCalledTimes(5)
  })

  it('does nothing without an account, and survives blocked storage', () => {
    writeAssessmentCache(undefined, [rec()])
    removeFromAssessmentCache(undefined, 'a1')
    clearAssessmentCache(undefined)
    expect(localStorage.length).toBe(0)
    for (const m of ['getItem', 'setItem', 'removeItem']) vi.spyOn(Storage.prototype, m).mockImplementation(() => { throw new Error('blocked') })
    expect(() => { writeAssessmentCache('u1', [rec()]); removeFromAssessmentCache('u1', 'a1'); clearAssessmentCache('u1'); assessmentStamp('u1') }).not.toThrow()
    expect(readAssessmentCache('u1')).toEqual([])
  })
})
