// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useStore } from '../store/useStore.js'
import { clearAssessmentCache, readAssessmentCache, removeFromAssessmentCache, writeAssessmentCache } from './assessment-cache.js'

const mine = vi.fn()
vi.mock('./assessments-api.js', () => ({ myAssessments: (...a) => mine(...a) }))
const { refreshAssessments, syncAssessments } = await import('./assessment-sync.js')

const rec = (over = {}) => ({ id: 'a1', date: '2026-01-10', profile: {}, values: {}, note: '', concludedAt: 5, ...over })
const ids = uid => readAssessmentCache(uid).map(r => r.id)
const KEY = 'gym_assessments_v1:u1'
// a request that is still out: `done` answers it
const pending = () => {
  let done
  mine.mockReturnValue(new Promise(r => { done = r }))
  return list => done(list)
}
let original

beforeEach(() => {
  original = useStore.getState()
  mine.mockReset()
  useStore.setState({ user: { id: 'u1', role: 'student' } })
})
afterEach(() => { useStore.setState(original); localStorage.clear() })

describe('syncAssessments', () => {
  it('writes the answer only while the stamp holds', async () => {
    const write = vi.fn()
    await syncAssessments({ fetch: async () => [1], stamp: () => 'a', write })
    expect(write).toHaveBeenCalledWith([1])
    let n = 0
    await syncAssessments({ fetch: async () => [2], stamp: () => n++, write })
    expect(write).toHaveBeenCalledTimes(1)
  })
})

describe('refreshAssessments', () => {
  it('keeps what the server answers, and an empty answer empties the copy', async () => {
    mine.mockResolvedValueOnce([rec()]).mockResolvedValue([])
    await refreshAssessments('u1')
    expect(ids('u1')).toEqual(['a1'])
    await refreshAssessments('u1')
    expect(ids('u1')).toEqual([])
  })

  it('keeps the copy on any error, a 404 too', async () => {
    writeAssessmentCache('u1', [rec()])
    for (const e of [Object.assign(new Error('not found'), { status: 404 }), new TypeError('Failed to fetch')]) {
      mine.mockRejectedValueOnce(e)
      await expect(refreshAssessments('u1')).resolves.toBeUndefined()
      expect(ids('u1')).toEqual(['a1'])
    }
  })

  it('never brings back a record removed while the request was out', async () => {
    writeAssessmentCache('u1', [rec(), rec({ id: 'a2' })])
    const answer = pending()
    const run = refreshAssessments('u1')
    removeFromAssessmentCache('u1', 'a1')
    answer([rec(), rec({ id: 'a2' })])
    await run
    expect(ids('u1')).toEqual(['a2'])
  })

  it('drops the old answer even when the removed record was not in the copy', async () => {
    const answer = pending()
    const run = refreshAssessments('u1')
    removeFromAssessmentCache('u1', 'a1')
    answer([rec()])
    await run
    expect(ids('u1')).toEqual([])
  })

  it('drops an answer after a clear, even when the same account is back', async () => {
    const answer = pending()
    const run = refreshAssessments('u1')
    clearAssessmentCache('u1')
    answer([rec()])
    await run
    expect(localStorage.getItem(KEY)).toBeNull()
  })

  it('drops an answer after another tab changed the copy', async () => {
    writeAssessmentCache('u1', [rec()])
    const answer = pending()
    const run = refreshAssessments('u1')
    localStorage.removeItem(KEY)
    answer([rec()])
    await run
    expect(localStorage.getItem(KEY)).toBeNull()
  })

  it('writes nothing once another account is signed in, or the browser is another\'s', async () => {
    let answer = pending()
    let run = refreshAssessments('u1')
    useStore.setState({ user: { id: 'u2' } })
    answer([rec()])
    await run
    useStore.setState({ user: { id: 'u1' } })
    answer = pending()
    run = refreshAssessments('u1')
    localStorage.setItem('gym_owner', 'u2')
    answer([rec()])
    await run
    expect(localStorage.getItem(KEY)).toBeNull()
    expect(localStorage.getItem('gym_assessments_v1:u2')).toBeNull()
  })

  it('asks nothing without an account', async () => {
    await refreshAssessments(undefined)
    expect(mine).not.toHaveBeenCalled()
  })
})
