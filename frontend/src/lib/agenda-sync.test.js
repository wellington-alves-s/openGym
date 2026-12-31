// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useStore } from '../store/useStore.js'
import { clearAgendaCache, readAgendaCache } from './agenda-cache.js'

const mine = vi.fn()
vi.mock('./agenda-api.js', () => ({ myAgenda: (...a) => mine(...a) }))
const { refreshAgenda, syncAgenda } = await import('./agenda-sync.js')

const agenda = (name = 'Carla') => ({ trainer: { name }, items: [] })
const gone = () => Object.assign(new Error('not found'), { status: 404, data: { error: 'not found' } })
const KEY = 'gym_agenda_v1:u1'
// a request that is still out: `done` answers it, `fail` refuses it
const pending = () => {
  let done, fail
  mine.mockReturnValueOnce(new Promise((res, rej) => { done = res; fail = rej }))
  return { done: v => done(v), fail: e => fail(e) }
}
let original

beforeEach(() => {
  original = useStore.getState()
  mine.mockReset()
  useStore.setState({ user: { id: 'u1', role: 'student' } })
})
afterEach(() => { useStore.setState(original); localStorage.clear() })

describe('syncAgenda', () => {
  const run = async (fetch, stands = true) => {
    const write = vi.fn(), clear = vi.fn()
    const answered = await syncAgenda({ fetch, stands: () => stands, write, clear })
    return { answered, write, clear }
  }

  it('writes what the server answers', async () => {
    const { answered, write, clear } = await run(async () => agenda())
    expect(write).toHaveBeenCalledWith(agenda())
    expect(clear).not.toHaveBeenCalled()
    expect(answered).toBe(true)
  })

  it('404 clears', async () => {
    const { answered, write, clear } = await run(async () => { throw gone() })
    expect(clear).toHaveBeenCalledTimes(1)
    expect(write).not.toHaveBeenCalled()
    expect(answered).toBe('gone')
  })

  it('a network error keeps', async () => {
    for (const e of [new TypeError('Failed to fetch'), Object.assign(new Error('boom'), { status: 500 }), Object.assign(new Error('no'), { status: 401 }),
      // A proxy's own page, not the server saying there is no trainer.
      Object.assign(new Error('HTTP 404'), { status: 404, data: {} })]) {
      const { answered, write, clear } = await run(async () => { throw e })
      expect(clear).not.toHaveBeenCalled()
      expect(write).not.toHaveBeenCalled()
      expect(answered).toBe(false)
    }
  })

  it('an answer of another shape is no answer', async () => {
    for (const value of [{}, { items: [] }, { trainer: null, items: [] }, { trainer: { name: 'Carla' } }, { trainer: { name: 'Carla' }, items: {} }]) {
      const { answered, write, clear } = await run(async () => value)
      expect(write).not.toHaveBeenCalled()
      expect(clear).not.toHaveBeenCalled()
      expect(answered).toBe(false)
    }
  })

  it('neither writes nor clears once the answer is old', async () => {
    for (const fetch of [async () => agenda(), async () => { throw gone() }]) {
      const { write, clear } = await run(fetch, false)
      expect(write).not.toHaveBeenCalled()
      expect(clear).not.toHaveBeenCalled()
    }
  })
})

describe('refreshAgenda', () => {
  it('keeps the copy, and takes it away when there is no trainer any more', async () => {
    mine.mockResolvedValueOnce(agenda()).mockRejectedValueOnce(gone())
    await refreshAgenda('u1')
    expect(readAgendaCache('u1')).toEqual(agenda())
    await refreshAgenda('u1')
    expect(localStorage.getItem(KEY)).toBeNull()
  })

  it('an answer that started before a clear is dropped', async () => {
    const answer = pending()
    const run = refreshAgenda('u1')
    clearAgendaCache('u1')
    answer.done(agenda())
    await run
    expect(localStorage.getItem(KEY)).toBeNull()
  })

  // Two requests, the first asked before the second.
  const two = () => {
    const first = pending(), older = refreshAgenda('u1'), second = pending(), newer = refreshAgenda('u1')
    return { first, older, second, newer }
  }

  it('the older answer lands first: the newer one still counts', async () => {
    for (const [settle, left] of [[a => a.done(agenda('New')), agenda('New')], [a => a.fail(gone()), null]]) {
      const { first, older, second, newer } = two()
      first.done(agenda('Old'))
      await older
      expect(readAgendaCache('u1')).toEqual(agenda('Old'))
      settle(second)
      await newer
      expect(readAgendaCache('u1')).toEqual(left)
    }
  })

  it('the newer answer lands first: the older one is dropped', async () => {
    for (const settle of [a => a.done(agenda('Old')), a => a.fail(gone())]) {
      const { first, older, second, newer } = two()
      second.done(agenda('New'))
      await newer
      settle(first)
      await older
      expect(readAgendaCache('u1')).toEqual(agenda('New'))
    }
  })

  it('a 404 is an answer like any other: a newer one is kept after it, an older one is not', async () => {
    let r = two()
    r.first.fail(gone())
    await r.older
    r.second.done(agenda('New'))
    await r.newer
    expect(readAgendaCache('u1')).toEqual(agenda('New'))
    r = two()
    r.second.fail(gone())
    await r.newer
    r.first.done(agenda('Old'))
    await r.older
    expect(localStorage.getItem(KEY)).toBeNull()
  })

  it('a newer request that failed does not hold back the older answer', async () => {
    const { first, older, second, newer } = two()
    second.fail(new TypeError('Failed to fetch'))
    await newer
    first.done(agenda())
    await older
    expect(readAgendaCache('u1')).toEqual(agenda())
  })

  it('an answer for an account no longer signed in is not written', async () => {
    let answer = pending()
    let run = refreshAgenda('u1')
    useStore.setState({ user: { id: 'u2' } })
    answer.done(agenda())
    await run
    useStore.setState({ user: { id: 'u1' } })
    answer = pending()
    run = refreshAgenda('u1')
    localStorage.setItem('gym_owner', 'u2')
    answer.done(agenda())
    await run
    expect(localStorage.getItem(KEY)).toBeNull()
    expect(localStorage.getItem('gym_agenda_v1:u2')).toBeNull()
  })

  it('asks nothing without an account', async () => {
    expect(await refreshAgenda(undefined)).toBe(false)
    expect(mine).not.toHaveBeenCalled()
  })
})
